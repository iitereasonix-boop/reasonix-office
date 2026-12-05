import { NextRequest, NextResponse } from "next/server";
import { AssignmentStatus } from "@prisma/client";
import { z } from "zod";
import { clientIp, rateLimit } from "@/lib/api";
import { systemUser, withDatabaseAccess } from "@/lib/auth";
import { hashToken } from "@/lib/office-data";
import { office } from "@/lib/office";

// The correspondent has no account: the link's token is their only key, limited to one
// instruction, its chosen documents, and the time the office set. Nothing else is reachable.

const resultSchema = z.object({
  token: z.string().min(20).max(100),
  resultNote: z.string().trim().min(3).max(5000),
  expenseAmount: z.number().nonnegative().max(1_000_000).optional(),
  expenseNote: z.string().trim().max(500).optional(),
});

const fail = (message: string, status = 404) => NextResponse.json({ error: message }, { status });

async function load(token: string) {
  const actor = await systemUser();
  if (!actor) return null;
  const assignment = await withDatabaseAccess(actor, (tx) => tx.correspondentAssignment.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { correspondent: { select: { name: true } }, legalCase: { select: { caseNumber: true, title: true, courtCity: true, mojCourt: true } } },
  }));
  if (!assignment || assignment.status === AssignmentStatus.CANCELLED || assignment.expiresAt < new Date()) return null;
  return { actor, assignment };
}

export async function GET(request: NextRequest) {
  if (!rateLimit(`assignment:${clientIp(request)}`, 60, 60_000)) return fail("محاولات كثيرة. حاول بعد دقيقة.", 429);
  const token = request.nextUrl.searchParams.get("token") ?? "";
  const found = await load(token);
  if (!found) return fail("الرابط غير صالح أو انتهت صلاحيته. اطلب من المكتب رابطاً جديداً.");
  const { actor, assignment } = found;
  const docId = request.nextUrl.searchParams.get("doc");
  if (docId) {
    if (!assignment.documentIds.includes(docId)) return fail("المستند غير مشمول بهذا التكليف.", 403);
    const document = await withDatabaseAccess(actor, (tx) => tx.document.findFirst({ where: { id: docId, caseId: assignment.caseId, deletedAt: null }, select: { content: true, mimeType: true, fileName: true } }));
    if (!document) return fail("المستند غير موجود.");
    await withDatabaseAccess(actor, (tx) => tx.auditLog.create({ data: { userId: actor.id, caseId: assignment.caseId, action: "CORRESPONDENT_DOWNLOADED", entityType: "CorrespondentAssignment", entityId: assignment.id, details: { documentId: docId } } }));
    return new Response(new Uint8Array(document.content), {
      headers: { "Content-Type": document.mimeType, "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(document.fileName)}`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
    });
  }
  const documents = await withDatabaseAccess(actor, async (tx) => {
    if (!assignment.openedAt) await tx.correspondentAssignment.update({ where: { id: assignment.id }, data: { openedAt: new Date() } });
    return tx.document.findMany({ where: { id: { in: assignment.documentIds }, deletedAt: null }, select: { id: true, title: true, fileName: true, size: true } });
  });
  return NextResponse.json({
    office: office.name,
    correspondent: assignment.correspondent.name,
    case: { caseNumber: assignment.legalCase.caseNumber, title: assignment.legalCase.title, court: assignment.legalCase.mojCourt ?? assignment.legalCase.courtCity },
    task: assignment.task, dueAt: assignment.dueAt, expiresAt: assignment.expiresAt, status: assignment.status,
    resultNote: assignment.resultNote, resultAt: assignment.resultAt, expenseAmount: assignment.expenseAmount,
    documents,
  }, { headers: { "Cache-Control": "private, no-store" } });
}

/** The correspondent reports what was done and what it cost. A report is final once sent. */
export async function POST(request: NextRequest) {
  if (!rateLimit(`assignment-post:${clientIp(request)}`, 10, 60_000)) return fail("محاولات كثيرة. حاول بعد دقيقة.", 429);
  const parsed = resultSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("اكتب نتيجة الإجراء.", 400);
  const found = await load(parsed.data.token);
  if (!found) return fail("الرابط غير صالح أو انتهت صلاحيته.");
  const { actor, assignment } = found;
  if (assignment.status === AssignmentStatus.DONE) return fail("أُرسلت نتيجة هذا التكليف مسبقاً.", 409);
  await withDatabaseAccess(actor, async (tx) => {
    await tx.correspondentAssignment.update({
      where: { id: assignment.id },
      data: { status: AssignmentStatus.DONE, resultNote: parsed.data.resultNote, resultAt: new Date(), expenseAmount: parsed.data.expenseAmount, expenseNote: parsed.data.expenseNote },
    });
    await tx.auditLog.create({ data: { userId: actor.id, caseId: assignment.caseId, action: "CORRESPONDENT_REPORTED", entityType: "CorrespondentAssignment", entityId: assignment.id, details: { by: assignment.correspondent.name, expense: parsed.data.expenseAmount ?? 0 } } });
  });
  return NextResponse.json({ ok: true });
}
