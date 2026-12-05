import { NextResponse } from "next/server";
import { ExpiringKind, Role } from "@prisma/client";
import { z } from "zod";
import { HttpError, parseBody, requireId, route, staffRoles } from "@/lib/api";
import { logAudit, withDatabaseAccess } from "@/lib/auth";
import { staffNames } from "@/lib/office-data";
import { prisma } from "@/lib/prisma";

const createSchema = z.object({
  caseId: z.string().optional(),
  kind: z.nativeEnum(ExpiringKind),
  title: z.string().trim().min(2).max(200),
  holderName: z.string().trim().min(2).max(160),
  expiresAt: z.string().datetime(),
  remindDays: z.number().int().min(0).max(365).default(30),
  responsibleId: z.string().min(1),
  notes: z.string().trim().max(1000).optional(),
});
const renewSchema = z.object({ expiresAt: z.string().datetime(), notes: z.string().trim().max(1000).optional() });

export const GET = route(staffRoles, async (user) => {
  const items = await withDatabaseAccess(user, (tx) => tx.expiringDocument.findMany({ where: { deletedAt: null }, orderBy: { expiresAt: "asc" }, take: 1000 }));
  const cases = await withDatabaseAccess(user, (tx) => tx.legalCase.findMany({ where: { id: { in: items.map((item) => item.caseId).filter((id): id is string => Boolean(id)) } }, select: { id: true, caseNumber: true } }));
  const caseNumber = new Map(cases.map((item) => [item.id, item.caseNumber]));
  const names = await staffNames(items.map((item) => item.responsibleId));
  const now = Date.now();
  return {
    items: items.map((item) => {
      const daysLeft = Math.ceil((item.expiresAt.getTime() - now) / 86_400_000);
      return {
        ...item, caseNumber: item.caseId ? caseNumber.get(item.caseId) ?? null : null, responsibleName: names.get(item.responsibleId) ?? "—", daysLeft,
        state: daysLeft < 0 ? "expired" : daysLeft <= item.remindDays ? "renew" : "valid",
      };
    }),
  };
});

export const POST = route(staffRoles, async (user, request) => {
  const input = await parseBody(request, createSchema, "راجع الوثيقة وتاريخ انتهائها والمسؤول عن تجديدها.");
  if (!(await prisma.user.findFirst({ where: { id: input.responsibleId, active: true, role: { not: Role.CLIENT } }, select: { id: true } }))) throw new HttpError("المسؤول المختار غير متاح.");
  const item = await withDatabaseAccess(user, async (tx) => {
    if (input.caseId && !(await tx.legalCase.findFirst({ where: { id: input.caseId, deletedAt: null }, select: { id: true } }))) throw new HttpError("القضية غير موجودة أو غير متاحة لك.", 404);
    return tx.expiringDocument.create({ data: { ...input, expiresAt: new Date(input.expiresAt), createdById: user.id } });
  });
  await logAudit(user, "EXPIRY_TRACKED", "ExpiringDocument", item.id, { title: item.title }, item.caseId ?? undefined);
  return NextResponse.json({ item }, { status: 201 });
});

/** Records a renewal: the new expiry date replaces the old one. */
export const PATCH = route(staffRoles, async (user, request) => {
  const id = requireId(request);
  const input = await parseBody(request, renewSchema, "أدخل تاريخ الانتهاء الجديد.");
  const item = await withDatabaseAccess(user, async (tx) => {
    const existing = await tx.expiringDocument.findFirst({ where: { id, deletedAt: null } });
    if (!existing) throw new HttpError("الوثيقة غير موجودة أو لست مسؤولاً عنها.", 404);
    if (new Date(input.expiresAt) <= existing.expiresAt) throw new HttpError("تاريخ الانتهاء الجديد يجب أن يكون بعد القديم.");
    return tx.expiringDocument.update({ where: { id }, data: { expiresAt: new Date(input.expiresAt), renewedAt: new Date(), notes: input.notes ?? existing.notes } });
  });
  await logAudit(user, "EXPIRY_RENEWED", "ExpiringDocument", id, { expiresAt: input.expiresAt }, item.caseId ?? undefined);
  return { item };
});

export const DELETE = route([Role.SENIOR_LAWYER, Role.SECRETARY], async (user, request) => {
  const id = requireId(request);
  await withDatabaseAccess(user, async (tx) => {
    if (!(await tx.expiringDocument.updateMany({ where: { id, deletedAt: null }, data: { deletedAt: new Date() } })).count) throw new HttpError("الوثيقة غير موجودة.", 404);
  });
  await logAudit(user, "EXPIRY_REMOVED", "ExpiringDocument", id);
  return { ok: true };
});
