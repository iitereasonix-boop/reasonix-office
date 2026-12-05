import { EmailMailbox, EmailSignatureKind, EmailStatus } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";
import { HttpError, parseBody, route, staffRoles } from "@/lib/api";
import { logAudit, withDatabaseAccess } from "@/lib/auth";
import { staffNames } from "@/lib/office-data";
import { isMailConfigured, mailTransport, testMode } from "@/lib/mailer";
import { office } from "@/lib/office";
import { composeEmail, LOGO_CID, officeSignatureLines, signatureLines } from "@/lib/signature";

const address = z.string().trim().toLowerCase().email().max(200);
const schema = z.object({
  caseId: z.string().optional(),
  to: z.array(address).min(1).max(20),
  cc: z.array(address).max(20).default([]),
  subject: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(20_000),
  mailbox: z.nativeEnum(EmailMailbox),
  includeSignature: z.boolean().default(true),
});

const mailFields = { mailHost: true, mailPort: true, mailUser: true, mailPassword: true, mailFromName: true, officeSignature: true, emailLogo: true, emailLogoMimeType: true } as const;

/** Sent mail; ?meta=1 returns what the composer needs to know about the office mailbox. */
export const GET = route(staffRoles, async (user, request) => {
  const params = request.nextUrl.searchParams;
  if (params.get("meta")) {
    const settings = await withDatabaseAccess(user, (tx) => tx.officeSetting.findUniqueOrThrow({ where: { id: 1 }, select: { mailHost: true, mailPort: true, mailUser: true, mailPassword: true, mailFromName: true, officeSignature: true, emailLogoMimeType: true } }));
    return {
      configured: isMailConfigured(settings), sharedAddress: settings.mailUser, sharedName: settings.mailFromName || office.name,
      officeSignature: settings.officeSignature, logo: Boolean(settings.emailLogoMimeType),
    };
  }
  const caseId = params.get("caseId") ?? undefined;
  const emails = await withDatabaseAccess(user, (tx) => tx.emailMessage.findMany({
    where: { caseId },
    include: { legalCase: { select: { id: true, caseNumber: true } } },
    orderBy: { createdAt: "desc" },
    take: 200,
  }));
  const names = await staffNames(emails.map((item) => item.sentById));
  return { emails: emails.map((item) => ({ ...item, sentByName: names.get(item.sentById) ?? "—" })) };
});

/**
 * Sends from the office mailbox. The signature is chosen here, never by the browser: the sender's own
 * signature for a personal email, the office's general signature for the shared mailbox, so another
 * person's signature can never be attached by mistake.
 */
export const POST = route(staffRoles, async (user, request) => {
  const input = await parseBody(request, schema, "راجع عناوين البريد والموضوع ونص الرسالة.");
  const prepared = await withDatabaseAccess(user, async (tx) => {
    if (input.caseId && !(await tx.legalCase.findFirst({ where: { id: input.caseId, deletedAt: null }, select: { id: true } }))) throw new HttpError("القضية غير موجودة أو غير متاحة لك.", 404);
    const settings = await tx.officeSetting.findUniqueOrThrow({ where: { id: 1 }, select: mailFields });
    const own = input.mailbox === EmailMailbox.PERSONAL ? await tx.userSignature.findUnique({ where: { userId: user.id } }) : null;
    return { settings, own };
  });
  const { settings, own } = prepared;
  if (!isMailConfigured(settings)) throw new HttpError("لم يُربط بريد المكتب بعد. يربطه المحامي صاحب المكتب من الإعدادات ← بريد المكتب.", 409);

  let lines: string[] = [];
  let kind: EmailSignatureKind = EmailSignatureKind.NONE;
  let logo = false;
  if (input.includeSignature) {
    if (input.mailbox === EmailMailbox.SHARED) {
      lines = officeSignatureLines(settings.officeSignature);
      if (lines.length) { kind = EmailSignatureKind.OFFICE; logo = Boolean(settings.emailLogo); }
    } else if (own) {
      lines = signatureLines(own);
      kind = EmailSignatureKind.PERSONAL;
      logo = own.includeLogo && Boolean(settings.emailLogo);
    }
  }
  const { text, html } = composeEmail(input.body, lines, logo);
  const personal = input.mailbox === EmailMailbox.PERSONAL;
  const message = {
    from: { name: personal ? user.name : settings.mailFromName || office.name, address: settings.mailUser as string },
    replyTo: personal ? own?.email || user.email : undefined,
    to: input.to, cc: input.cc.length ? input.cc : undefined, subject: input.subject, text, html,
    attachments: logo && settings.emailLogo ? [{ filename: "logo", content: Buffer.from(settings.emailLogo), contentType: settings.emailLogoMimeType ?? "image/png", cid: LOGO_CID }] : undefined,
  };

  let status: EmailStatus = EmailStatus.SENT;
  let error: string | null = null;
  let providerId: string | null = null;
  let built: unknown = null;
  try {
    const info = await mailTransport(settings).sendMail(message);
    providerId = info.messageId ?? null;
    if (testMode()) built = JSON.parse(String((info as { message?: unknown }).message));
  } catch (issue) {
    status = EmailStatus.FAILED;
    error = issue instanceof Error ? issue.message.slice(0, 500) : "تعذر الإرسال.";
  }
  const email = await withDatabaseAccess(user, (tx) => tx.emailMessage.create({
    data: { caseId: input.caseId, sentById: user.id, mailbox: input.mailbox, to: input.to, cc: input.cc, subject: input.subject, body: input.body, signature: kind, status, error, providerId },
  }));
  await logAudit(user, status === EmailStatus.SENT ? "EMAIL_SENT" : "EMAIL_FAILED", "EmailMessage", email.id, { mailbox: input.mailbox, recipients: input.to.length + input.cc.length, signature: kind }, input.caseId);
  if (status === EmailStatus.FAILED) throw new HttpError("لم يقبل خادم البريد الرسالة. تأكد من إعدادات بريد المكتب أو حاول لاحقاً.", 502);
  return NextResponse.json({ email, ...(built ? { sent: built } : {}) }, { status: 201 });
});
