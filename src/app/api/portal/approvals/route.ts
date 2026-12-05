import { ApprovalStatus, Role } from "@prisma/client";
import { z } from "zod";
import { HttpError, parseBody, route } from "@/lib/api";
import { logAudit, withDatabaseAccess } from "@/lib/auth";

const schema = z.object({ id: z.string().min(1), approve: z.boolean(), note: z.string().trim().max(1000).optional() });

/** The client answers a pending request; the text they saw stays in the file next to their answer. */
export const PATCH = route([Role.CLIENT], async (user, request) => {
  const input = await parseBody(request, schema, "اختر الموافقة أو الرفض.");
  const approval = await withDatabaseAccess(user, async (tx) => {
    const existing = await tx.clientApproval.findFirst({ where: { id: input.id, clientId: user.clientId ?? "", status: ApprovalStatus.PENDING } });
    if (!existing) throw new HttpError("الطلب غير موجود أو تمت الإجابة عليه.", 404);
    const answered = await tx.clientApproval.update({
      where: { id: existing.id },
      data: { status: input.approve ? ApprovalStatus.APPROVED : ApprovalStatus.REJECTED, responseNote: input.note, respondedAt: new Date(), viewedAt: existing.viewedAt ?? new Date() },
    });
    return answered;
  });
  await logAudit(user, input.approve ? "APPROVAL_APPROVED" : "APPROVAL_REJECTED", "ClientApproval", approval.id, { note: Boolean(input.note) }, approval.caseId);
  return { approval: { id: approval.id, status: approval.status, respondedAt: approval.respondedAt } };
});
