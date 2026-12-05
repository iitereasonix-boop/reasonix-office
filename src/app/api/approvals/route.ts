import { NextResponse } from "next/server";
import { ApprovalKind, ApprovalStatus } from "@prisma/client";
import { z } from "zod";
import { HttpError, officeRoles, parseBody, requireId, route, staffRoles } from "@/lib/api";
import { logAudit, withDatabaseAccess } from "@/lib/auth";
import { staffNames } from "@/lib/office-data";

const schema = z.object({
  caseId: z.string().min(1),
  kind: z.nativeEnum(ApprovalKind),
  title: z.string().trim().min(3).max(200),
  body: z.string().trim().min(10).max(5000),
  amount: z.number().nonnegative().max(1_000_000_000).optional(),
});

export const GET = route(staffRoles, async (user, request) => {
  const caseId = request.nextUrl.searchParams.get("caseId") ?? undefined;
  const approvals = await withDatabaseAccess(user, (tx) =>
    tx.clientApproval.findMany({
      where: { caseId, legalCase: { deletedAt: null } },
      include: { legalCase: { select: { id: true, caseNumber: true, client: { select: { name: true } } } } },
      orderBy: { createdAt: "desc" },
      take: 300,
    }),
  );
  const names = await staffNames(approvals.map((item) => item.requestedById));
  return { approvals: approvals.map((item) => ({ ...item, requestedByName: names.get(item.requestedById) ?? "—" })) };
});

/** Sends a request to the client's portal. Its wording is fixed from this moment. */
export const POST = route(officeRoles, async (user, request) => {
  const input = await parseBody(request, schema, "اكتب عنوان الطلب ونصه كما سيراه الموكل.");
  const approval = await withDatabaseAccess(user, async (tx) => {
    const legalCase = await tx.legalCase.findFirst({ where: { id: input.caseId, deletedAt: null }, select: { id: true, clientId: true } });
    if (!legalCase) throw new HttpError("القضية غير موجودة أو غير متاحة لك.", 404);
    return tx.clientApproval.create({ data: { ...input, clientId: legalCase.clientId, requestedById: user.id } });
  });
  await logAudit(user, "APPROVAL_REQUESTED", "ClientApproval", approval.id, { kind: approval.kind, title: approval.title }, approval.caseId);
  return NextResponse.json({ approval }, { status: 201 });
});

/** Withdraws a request the client has not answered yet. */
export const DELETE = route(officeRoles, async (user, request) => {
  const id = requireId(request);
  const approval = await withDatabaseAccess(user, async (tx) => {
    const existing = await tx.clientApproval.findFirst({ where: { id, status: ApprovalStatus.PENDING } });
    if (!existing) throw new HttpError("الطلب غير موجود أو أجاب عليه الموكل.", 404);
    return tx.clientApproval.update({ where: { id }, data: { status: ApprovalStatus.CANCELLED } });
  });
  await logAudit(user, "APPROVAL_CANCELLED", "ClientApproval", id, undefined, approval.caseId);
  return { ok: true };
});
