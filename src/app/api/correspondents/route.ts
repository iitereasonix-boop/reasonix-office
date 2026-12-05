import { NextResponse } from "next/server";
import { AssignmentStatus } from "@prisma/client";
import { z } from "zod";
import { HttpError, officeRoles, parseBody, requireId, route, staffRoles } from "@/lib/api";
import { logAudit, withDatabaseAccess } from "@/lib/auth";
import { hashToken, randomBytes } from "@/lib/office-data";

const correspondentSchema = z.object({
  name: z.string().trim().min(2).max(160),
  phone: z.string().trim().min(6).max(32),
  email: z.string().email().optional(),
  governorate: z.string().trim().max(80).optional(),
  notes: z.string().trim().max(1000).optional(),
});
const assignSchema = z.object({
  caseId: z.string().min(1),
  correspondentId: z.string().min(1),
  task: z.string().trim().min(5).max(3000),
  dueAt: z.string().datetime().optional(),
  documentIds: z.array(z.string()).max(30).default([]),
  validDays: z.number().int().min(1).max(60).default(14),
});
const updateSchema = z.object({ action: z.enum(["cancel", "record-expense"]) });

export const GET = route(staffRoles, async (user, request) => {
  const caseId = request.nextUrl.searchParams.get("caseId") ?? undefined;
  return withDatabaseAccess(user, async (tx) => ({
    correspondents: await tx.correspondent.findMany({ where: { deletedAt: null }, orderBy: { name: "asc" } }),
    assignments: await tx.correspondentAssignment.findMany({
      where: { caseId, legalCase: { deletedAt: null } },
      select: {
        id: true, caseId: true, task: true, dueAt: true, documentIds: true, expiresAt: true, status: true, openedAt: true, resultNote: true, resultAt: true,
        expenseAmount: true, expenseNote: true, expenseRecorded: true, createdAt: true,
        correspondent: { select: { id: true, name: true, phone: true, governorate: true } },
        legalCase: { select: { id: true, caseNumber: true, title: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 300,
    }),
  }));
});

/** Adds a correspondent, or (?action=assign) instructs one and returns the one-time link to send them. */
export const POST = route(officeRoles, async (user, request) => {
  if (request.nextUrl.searchParams.get("action") === "assign") {
    const input = await parseBody(request, assignSchema, "اكتب المطلوب من المحامي المراسل.");
    const token = randomBytes(24).toString("base64url");
    const assignment = await withDatabaseAccess(user, async (tx) => {
      const legalCase = await tx.legalCase.findFirst({ where: { id: input.caseId, deletedAt: null }, select: { id: true } });
      if (!legalCase) throw new HttpError("القضية غير موجودة أو غير متاحة لك.", 404);
      if (!(await tx.correspondent.findFirst({ where: { id: input.correspondentId, deletedAt: null }, select: { id: true } }))) throw new HttpError("المحامي المراسل غير موجود.", 404);
      const documents = await tx.document.count({ where: { id: { in: input.documentIds }, caseId: input.caseId, deletedAt: null } });
      if (documents !== input.documentIds.length) throw new HttpError("أحد المستندات المختارة ليس من ملف هذه القضية.");
      const { validDays, ...data } = input;
      return tx.correspondentAssignment.create({
        data: { ...data, dueAt: input.dueAt ? new Date(input.dueAt) : undefined, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + validDays * 86_400_000), createdById: user.id },
        select: { id: true, caseId: true, expiresAt: true },
      });
    });
    await logAudit(user, "CORRESPONDENT_ASSIGNED", "CorrespondentAssignment", assignment.id, { documents: input.documentIds.length }, assignment.caseId);
    const origin = request.headers.get("x-forwarded-host") ? `https://${request.headers.get("x-forwarded-host")}` : request.nextUrl.origin;
    // The token is shown once; only its hash is kept.
    return NextResponse.json({ assignment, link: `${origin}/assignment/${token}` }, { status: 201 });
  }
  const input = await parseBody(request, correspondentSchema, "اكتب اسم المحامي ورقم هاتفه.");
  const correspondent = await withDatabaseAccess(user, (tx) => tx.correspondent.create({ data: input }));
  await logAudit(user, "CORRESPONDENT_ADDED", "Correspondent", correspondent.id, { name: correspondent.name });
  return NextResponse.json({ correspondent }, { status: 201 });
});

/** Cancels the link, or records the returned expense on the case. */
export const PATCH = route(officeRoles, async (user, request) => {
  const id = requireId(request);
  const { action } = await parseBody(request, updateSchema, "حدد الإجراء.");
  const assignment = await withDatabaseAccess(user, async (tx) => {
    const existing = await tx.correspondentAssignment.findFirst({ where: { id }, include: { correspondent: { select: { name: true } } } });
    if (!existing) throw new HttpError("التكليف غير موجود.", 404);
    if (action === "cancel") return tx.correspondentAssignment.update({ where: { id }, data: { status: AssignmentStatus.CANCELLED, expiresAt: new Date() } });
    if (!existing.expenseAmount || existing.expenseRecorded) throw new HttpError("لا توجد مصاريف جديدة لتسجيلها.", 409);
    await tx.caseExpense.create({
      data: {
        caseId: existing.caseId, amount: existing.expenseAmount, spentAt: existing.resultAt ?? new Date(), category: "أخرى",
        description: `محامٍ مراسل (${existing.correspondent.name})${existing.expenseNote ? `: ${existing.expenseNote}` : ""}`.slice(0, 500), createdById: user.id,
      },
    });
    return tx.correspondentAssignment.update({ where: { id }, data: { expenseRecorded: true } });
  });
  await logAudit(user, action === "cancel" ? "CORRESPONDENT_CANCELLED" : "CORRESPONDENT_EXPENSE_RECORDED", "CorrespondentAssignment", id, undefined, assignment.caseId);
  return { assignment };
});
