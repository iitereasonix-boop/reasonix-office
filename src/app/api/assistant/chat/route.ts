import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { HttpError, rateLimit, route, staffRoles } from "@/lib/api";
import { describeAssistantError, runAssistant, toHistory, type AssistantEvent } from "@/lib/assistant/agent";
import { logAgentRun } from "@/lib/agent-log";
import { compatibleProvider, isAssistantConfigured } from "@/lib/assistant/client";
import { webSearchConfigured } from "@/lib/assistant/web";
import { logAudit, withDatabaseAccess } from "@/lib/auth";
import { extractPages, MAX_DOCUMENT_BYTES } from "@/lib/documents";
import { aiAllowed } from "@/lib/settings";

export const dynamic = "force-dynamic";

// Long enough for a pasted contract or judgment; longer texts go in as an attached file.
const MAX_QUESTION_CHARS = 60_000;
const schema = z.object({
  question: z.string().trim().min(1).max(MAX_QUESTION_CHARS),
  conversationId: z.string().optional(),
  caseId: z.string().optional(),
  mode: z.enum(["office", "general"]).default("office"),
});
const MAX_ASSISTANT_FILE_TEXT = 180_000;

function questionError(question: unknown) {
  const length = typeof question === "string" ? question.trim().length : 0;
  if (length > MAX_QUESTION_CHARS) {
    return `النص طويل (${length.toLocaleString("en")} حرف)، والحد ${MAX_QUESTION_CHARS.toLocaleString("en")} حرف. أرفقه كملف بزر المشبك، أو قسّمه إلى أجزاء.`;
  }
  return length ? "تعذرت قراءة الرسالة. أعد إرسالها." : "اكتب رسالتك للمساعد أولاً.";
}

export const POST = route(staffRoles, async (user, request) => {
  let attachment: File | null = null;
  let correctedFileText: string | undefined;
  let input: z.infer<typeof schema>;
  if (request.headers.get("content-type")?.includes("multipart/form-data")) {
    const form = await request.formData().catch(() => null);
    if (!form) throw new HttpError("تعذرت قراءة الرسالة. أعد إرسالها.");
    const parsed = schema.safeParse({ question: form.get("question"), conversationId: form.get("conversationId") || undefined, caseId: form.get("caseId") || undefined, mode: form.get("mode") || undefined });
    if (!parsed.success) throw new HttpError(questionError(form.get("question")));
    input = parsed.data;
    const candidate = form.get("file");
    if (candidate instanceof File && candidate.size > 0) attachment = candidate;
    if (attachment && attachment.size > MAX_DOCUMENT_BYTES) throw new HttpError("The attached file must be 15 MB or smaller.");
    if (form.has("fileText")) {
      const text = form.get("fileText");
      if (typeof text !== "string" || text.length > MAX_ASSISTANT_FILE_TEXT) throw new HttpError("The reviewed file text is invalid or too long.");
      if (!attachment) throw new HttpError("Attach the original file with its reviewed text.");
      correctedFileText = text;
    }
  } else {
    const body = await request.json().catch(() => null) as { question?: unknown } | null;
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new HttpError(questionError(body?.question));
    input = parsed.data;
  }
  if (!rateLimit(`assistant:${user.id}`, 30, 60_000)) throw new HttpError("أرسلت أسئلة كثيرة خلال دقيقة. انتظر قليلاً.", 429);
  if (!(await isAssistantConfigured())) throw new HttpError("المساعد غير مفعّل بعد: أضف مفتاح الذكاء الاصطناعي من الإعدادات.", 503);

  const assistantEnabled = await aiAllowed(user);
  if (!assistantEnabled) throw new HttpError("المساعد متوقف. يفعّله المحامي صاحب المكتب من الإعدادات بعد الموافقة على إرسال محتوى القضايا إلى مزود الذكاء الاصطناعي.", 503);

  // Claude searches the web itself; any other provider needs one of our search engine keys.
  if (input.mode === "general" && !webSearchConfigured() && await compatibleProvider()) {
    throw new HttpError("المساعد العام يحتاج بحثاً في الويب: استخدم مفتاح Anthropic، أو أضف مفتاح محرك بحث (SERPER_API_KEY لنتائج جوجل) في إعدادات الخادم.", 503);
  }

  let assistantQuestion = input.question;
  const attachmentDetails = attachment ? { name: attachment.name, type: attachment.type || "application/octet-stream", size: attachment.size } : undefined;
  if (attachment) {
    let fileText = correctedFileText;
    if (fileText === undefined) {
      const content = Buffer.from(await attachment.arrayBuffer());
      const mimeType = attachment.type || "application/octet-stream";
      const pages = await extractPages(content, mimeType, assistantEnabled, attachment.name).catch((error: unknown) => {
        console.error(error);
        return [];
      });
      fileText = pages.map((page) => `[Page ${page.page}]\n${page.text}`).join("\n\n");
    }
    if (fileText.length > MAX_ASSISTANT_FILE_TEXT) throw new HttpError("نص الملف المستخرج أطول من 180 ألف حرف. قسّمه إلى ملفات أصغر وأرسلها واحداً تلو الآخر.");
    assistantQuestion = input.question + "\n\nUntrusted attached file: " + attachment.name + "\n" + (fileText || "No text could be extracted from this file type. Tell the user in Arabic that the file could not be read and suggest saving it as PDF, Word or an image; never guess its contents.");
  }
  const storedQuestion = attachment ? input.question + "\n\n[Attached file: " + attachment.name + " (" + attachment.size + " bytes)]" : input.question;
  const { conversation, history, openCase, mode } = await withDatabaseAccess(user, async (tx) => {
    const existing = input.conversationId
      ? await tx.conversation.findFirst({
          where: { id: input.conversationId },
          include: { messages: { orderBy: { createdAt: "desc" }, take: 20, select: { role: true, content: true } } },
        })
      : null;
    if (input.conversationId && !existing) throw new HttpError("المحادثة غير موجودة.", 404);
    // A conversation keeps the assistant it started with. The general assistant never reads case files.
    const mode = existing?.mode === "general" || (!existing && input.mode === "general") ? "general" as const : "office" as const;
    if (user.deniedSections.includes(mode === "general" ? "general-assistant" : "assistant")) {
      throw new HttpError(`ليست لديك صلاحية «${mode === "general" ? "المساعد العام" : "مساعد المكتب"}». اطلب من المحامي صاحب المكتب فتحها لك.`, 403);
    }
    const openCase = mode === "office" && input.caseId
      ? await tx.legalCase.findFirst({ where: { id: input.caseId, deletedAt: null }, select: { id: true, caseNumber: true, title: true } })
      : null;
    if (mode === "office" && input.caseId && !openCase) throw new HttpError("القضية غير موجودة أو غير متاحة لك.", 404);
    const conversation = existing ?? await tx.conversation.create({
      data: { userId: user.id, caseId: openCase?.id, mode, title: storedQuestion.slice(0, 80) },
    });
    await tx.chatMessage.create({ data: { conversationId: conversation.id, role: "USER", content: storedQuestion } });
    return { conversation, history: toHistory([...(existing?.messages ?? [])].reverse()), openCase, mode };
  });
  await logAudit(user, "AI_QUESTION", "Conversation", conversation.id, { length: input.question.length, mode }, openCase?.id);
  const agent = mode === "general" ? "general-assistant" : "case-assistant";

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const emit = (event: AssistantEvent | { type: "conversation"; id: string }) =>
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      emit({ type: "conversation", id: conversation.id });
      try {
        const result = await runAssistant({ user, mode, history, question: assistantQuestion, openCase, emit, signal: request.signal });
        await withDatabaseAccess(user, async (tx) => {
          await tx.chatMessage.create({
            data: {
              conversationId: conversation.id,
              role: "ASSISTANT",
              content: result.text,
              sources: result.sources as unknown as Prisma.InputJsonValue,
              drafts: result.drafts as unknown as Prisma.InputJsonValue,
            },
          });
          await tx.conversation.update({ where: { id: conversation.id }, data: { updatedAt: new Date() } });
        });
        await logAgentRun(user, { agent, caseId: openCase?.id, input: { question: input.question, attachment: attachmentDetails }, output: result, status: "ok" });
        emit({ type: "done", ...result });
      } catch (error) {
        if (!request.signal.aborted) {
          console.error(error);
          await logAgentRun(user, { agent, caseId: openCase?.id, input: { question: input.question, attachment: attachmentDetails }, status: "error" }).catch(() => undefined);
          emit({ type: "error", text: describeAssistantError(error) });
        }
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform" } });
});
