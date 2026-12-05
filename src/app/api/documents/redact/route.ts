import { NextResponse } from "next/server";
import { Role } from "@prisma/client";
import { z } from "zod";
import { HttpError, parseBody, route } from "@/lib/api";
import { logAudit, withDatabaseAccess } from "@/lib/auth";
import { normalizeArabic } from "@/lib/text";
import { applyRedaction, detectSensitive, REDACTION_LABELS, type RedactionKind } from "@/lib/workflows";

const schema = z.object({
  id: z.string().min(1),
  items: z.array(z.object({ kind: z.enum(["nationalId", "account", "phone", "address", "custom"]), value: z.string().trim().min(2).max(300) })).min(1).max(300),
});

/** Suggestions for the lawyer to confirm, found in the document's text. */
export const GET = route([Role.SENIOR_LAWYER, Role.TRAINEE_LAWYER], async (user, request) => {
  const id = request.nextUrl.searchParams.get("id");
  if (!id) throw new HttpError("اختر المستند.");
  const document = await withDatabaseAccess(user, (tx) =>
    tx.document.findFirst({ where: { id, deletedAt: null }, select: { id: true, title: true, redactedFromId: true, pages: { orderBy: { page: "asc" }, select: { page: true, text: true } } } }),
  );
  if (!document) throw new HttpError("المستند غير موجود أو غير متاح لك.", 404);
  if (!document.pages.length) throw new HttpError("لا يوجد نص مقروء في هذا المستند ليُحجب منه شيء.", 409);
  return { document: { id: document.id, title: document.title, pages: document.pages.length }, findings: detectSensitive(document.pages.map((page) => page.text).join("\n")), labels: REDACTION_LABELS };
});

/**
 * Makes a redacted copy: a new document whose stored text and file contain no hidden value, so
 * nothing can be copied or searched out of it. The original stays in the case untouched.
 */
export const POST = route([Role.SENIOR_LAWYER, Role.TRAINEE_LAWYER], async (user, request) => {
  const input = await parseBody(request, schema, "حدد ما يُحجب.");
  const values = input.items.map((item) => item.value);
  const copy = await withDatabaseAccess(user, async (tx) => {
    const original = await tx.document.findFirst({
      where: { id: input.id, deletedAt: null },
      select: { id: true, caseId: true, title: true, category: true, pages: { orderBy: { page: "asc" }, select: { page: true, text: true } } },
    });
    if (!original) throw new HttpError("المستند غير موجود أو غير متاح لك.", 404);
    let hidden = 0;
    const pages = original.pages.map((page) => {
      const result = applyRedaction(page.text, values);
      hidden += result.count;
      return { page: page.page, text: result.text };
    });
    if (!hidden) throw new HttpError("لم يُعثر على أي من القيم المحددة في نص المستند.", 409);
    const counts: Partial<Record<RedactionKind, number>> = {};
    for (const item of input.items) counts[item.kind] = (counts[item.kind] ?? 0) + 1;
    const content = Buffer.from(pages.map((page) => `— صفحة ${page.page} —\n${page.text}`).join("\n\n"), "utf8");
    return tx.document.create({
      data: {
        caseId: original.caseId, title: `${original.title} (نسخة محجوبة)`.slice(0, 200), fileName: `${original.title}-محجوب.txt`, mimeType: "text/plain",
        size: content.byteLength, content, category: original.category, pageCount: pages.length, extraction: "READY", uploadedById: user.id,
        redactedFromId: original.id, redactions: { counts, occurrences: hidden },
        pages: { create: pages.map((page) => ({ ...page, searchText: normalizeArabic(page.text) })) },
      },
      select: { id: true, title: true, caseId: true },
    });
  });
  await logAudit(user, "DOCUMENT_REDACTED", "Document", copy.id, { from: input.id, items: input.items.length }, copy.caseId);
  return NextResponse.json({ document: copy }, { status: 201 });
});
