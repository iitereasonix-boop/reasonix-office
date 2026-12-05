import { ApprovalStatus, CaseStatus, OriginalStatus, Role, type Prisma } from "@prisma/client";
import { z } from "zod";
import { HttpError, parseBody, route, staffRoles } from "@/lib/api";
import { logAudit, withDatabaseAccess } from "@/lib/auth";

const flags = z.object({
  feesSettled: z.boolean().optional(),
  expensesSettled: z.boolean().optional(),
  originalsReturned: z.boolean().optional(),
  finalCopyDelivered: z.boolean().optional(),
  notes: z.string().trim().max(2000).optional(),
});
const archiveSchema = z.object({ archive: z.literal(true) });

/** What still stands between a case and its archive, measured from the live records. */
async function facts(tx: Prisma.TransactionClient, caseId: string, senior: boolean) {
  const [invoices, unbilled, originals, approvals, tasks, hearings, filings, closing] = await Promise.all([
    senior ? tx.invoice.findMany({ where: { caseId, deletedAt: null }, select: { amount: true, payments: { select: { amount: true } } } }) : Promise.resolve([]),
    tx.caseExpense.aggregate({ where: { caseId, billable: true, invoiceId: null }, _sum: { amount: true }, _count: true }),
    tx.originalDocument.findMany({ where: { caseId, deletedAt: null, status: { not: OriginalStatus.RETURNED } }, select: { id: true, title: true, status: true, holder: true } }),
    tx.clientApproval.count({ where: { caseId, status: ApprovalStatus.PENDING } }),
    tx.task.count({ where: { caseId, deletedAt: null, completedAt: null } }),
    tx.hearing.count({ where: { caseId, deletedAt: null, startsAt: { gte: new Date() } } }),
    tx.filing.count({ where: { caseId, deletedAt: null, status: "READY" } }),
    tx.caseClosing.findUnique({ where: { caseId } }),
  ]);
  const billed = invoices.reduce((sum, invoice) => sum + Number(invoice.amount), 0);
  const paid = invoices.flatMap((invoice) => invoice.payments).reduce((sum, payment) => sum + Number(payment.amount), 0);
  return {
    closing,
    balance: senior ? Math.round((billed - paid) * 100) / 100 : null,
    unbilledExpenses: { amount: Number(unbilled._sum.amount ?? 0), count: unbilled._count },
    originalsHeld: originals,
    pendingApprovals: approvals,
    openTasks: tasks,
    upcomingHearings: hearings,
    readyFilings: filings,
  };
}

export const GET = route(staffRoles, async (user, request) => {
  const caseId = request.nextUrl.searchParams.get("caseId");
  if (!caseId) throw new HttpError("اختر القضية.");
  return withDatabaseAccess(user, async (tx) => {
    const legalCase = await tx.legalCase.findFirst({ where: { id: caseId, deletedAt: null }, select: { id: true, status: true, archivedAt: true } });
    if (!legalCase) throw new HttpError("القضية غير موجودة أو غير متاحة لك.", 404);
    return { case: legalCase, ...(await facts(tx, caseId, user.role === Role.SENIOR_LAWYER)) };
  });
});

/** Ticks checklist items. "Originals returned" cannot be ticked while any original is still held. */
export const PATCH = route([Role.SENIOR_LAWYER], async (user, request) => {
  const caseId = request.nextUrl.searchParams.get("caseId");
  if (!caseId) throw new HttpError("اختر القضية.");
  const input = await parseBody(request, flags, "راجع بنود قائمة الإغلاق.");
  const closing = await withDatabaseAccess(user, async (tx) => {
    const legalCase = await tx.legalCase.findFirst({ where: { id: caseId, deletedAt: null, archivedAt: null }, select: { id: true } });
    if (!legalCase) throw new HttpError("القضية غير موجودة أو مؤرشفة.", 404);
    if (input.originalsReturned) {
      const held = await tx.originalDocument.count({ where: { caseId, deletedAt: null, status: { not: OriginalStatus.RETURNED } } });
      if (held) throw new HttpError(`ما زال ${held} أصل لدى المكتب. سجّل تسليمه للموكل من سجل الأصول أولاً.`, 409);
    }
    return tx.caseClosing.upsert({ where: { caseId }, create: { caseId, ...input, startedById: user.id }, update: input });
  });
  await logAudit(user, "CLOSING_UPDATED", "CaseClosing", closing.id, { fields: Object.keys(input) }, caseId);
  return { closing };
});

/** Archives the case once every checklist item is done. */
export const POST = route([Role.SENIOR_LAWYER], async (user, request) => {
  const caseId = request.nextUrl.searchParams.get("caseId");
  if (!caseId) throw new HttpError("اختر القضية.");
  await parseBody(request, archiveSchema, "تأكيد الأرشفة مطلوب.");
  await withDatabaseAccess(user, async (tx) => {
    const closing = await tx.caseClosing.findUnique({ where: { caseId } });
    if (!closing || !closing.feesSettled || !closing.expensesSettled || !closing.originalsReturned || !closing.finalCopyDelivered) {
      throw new HttpError("أكمل كل بنود قائمة الإغلاق قبل الأرشفة.", 409);
    }
    const held = await tx.originalDocument.count({ where: { caseId, deletedAt: null, status: { not: OriginalStatus.RETURNED } } });
    if (held) throw new HttpError("ما زالت أصول لدى المكتب.", 409);
    const now = new Date();
    await tx.caseClosing.update({ where: { caseId }, data: { completedAt: now, completedById: user.id } });
    await tx.legalCase.update({ where: { id: caseId }, data: { status: CaseStatus.CLOSED, archivedAt: now } });
  });
  await logAudit(user, "CASE_ARCHIVED", "LegalCase", caseId, undefined, caseId);
  return { ok: true };
});
