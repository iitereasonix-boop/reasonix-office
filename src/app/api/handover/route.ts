import { NextResponse } from "next/server";
import { CaseStatus, HandoverItemKind, HandoverReason, Role } from "@prisma/client";
import { z } from "zod";
import { HttpError, parseBody, requireId, route, staffRoles } from "@/lib/api";
import { logAudit, withDatabaseAccess } from "@/lib/auth";
import { staffNames } from "@/lib/office-data";
import { prisma } from "@/lib/prisma";

const schema = z.object({
  fromUserId: z.string().min(1),
  reason: z.nativeEnum(HandoverReason),
  note: z.string().trim().max(1000).optional(),
  startsOn: z.string().datetime().optional(),
  endsOn: z.string().datetime().optional(),
  deactivate: z.boolean().optional(),
  items: z.array(z.object({ kind: z.nativeEnum(HandoverItemKind), entityId: z.string().min(1), toUserId: z.string().min(1) })).min(1).max(500),
});

/** Without userId: past handovers (senior) and the items handed to the user. With userId: that employee's open work. */
export const GET = route(staffRoles, async (user, request) => {
  const fromUserId = request.nextUrl.searchParams.get("userId");
  if (fromUserId) {
    if (user.role !== Role.SENIOR_LAWYER) throw new HttpError("تسليم الملفات للمحامي صاحب المكتب.", 403);
    const open = await withDatabaseAccess(user, async (tx) => ({
      cases: await tx.legalCase.findMany({
        where: { deletedAt: null, archivedAt: null, status: { not: CaseStatus.CLOSED }, OR: [{ assignedLawyerId: fromUserId }, { traineeLawyerId: fromUserId }] },
        select: {
          id: true, caseNumber: true, title: true, status: true, assignedLawyerId: true, traineeLawyerId: true, client: { select: { name: true } },
          hearings: { where: { deletedAt: null, startsAt: { gte: new Date() } }, orderBy: { startsAt: "asc" }, take: 1, select: { startsAt: true } },
        },
        orderBy: { updatedAt: "desc" },
      }),
      tasks: await tx.task.findMany({
        where: { deletedAt: null, completedAt: null, assigneeId: fromUserId },
        select: { id: true, title: true, dueAt: true, legalCase: { select: { caseNumber: true } } },
        orderBy: { dueAt: "asc" },
      }),
    }));
    return open;
  }
  const data = await withDatabaseAccess(user, async (tx) => ({
    handovers: user.role === Role.SENIOR_LAWYER ? await tx.handover.findMany({ orderBy: { createdAt: "desc" }, take: 30, include: { items: true } }) : [],
    received: await tx.handoverItem.findMany({ where: { toUserId: user.id }, orderBy: { id: "desc" }, take: 100, include: { handover: { select: { fromUserId: true, reason: true, createdAt: true } } } }),
  }));
  const names = await staffNames([
    ...data.handovers.flatMap((item) => [item.fromUserId, item.createdById, ...item.items.map((entry) => entry.toUserId)]),
    ...data.received.map((item) => item.handover.fromUserId),
  ]);
  const name = (id: string) => names.get(id) ?? "—";
  return {
    handovers: data.handovers.map((item) => ({ ...item, fromName: name(item.fromUserId), createdByName: name(item.createdById), items: item.items.map((entry) => ({ ...entry, toName: name(entry.toUserId) })) })),
    received: data.received.map((item) => ({ ...item, fromName: name(item.handover.fromUserId) })),
  };
});

/** Moves the chosen cases and tasks in one transaction and records who received each one. */
export const POST = route([Role.SENIOR_LAWYER], async (user, request) => {
  const input = await parseBody(request, schema, "اختر الموظف وما سيُسلَّم ولمن.");
  const people = await prisma.user.findMany({ where: { id: { in: input.items.map((item) => item.toUserId) }, active: true, role: { not: Role.CLIENT } }, select: { id: true, role: true } });
  const roleOf = new Map(people.map((person) => [person.id, person.role]));
  for (const item of input.items) {
    const role = roleOf.get(item.toUserId);
    if (!role || item.toUserId === input.fromUserId) throw new HttpError("أحد المستلمين غير متاح أو هو نفس الموظف المغادر.");
    if (item.kind === HandoverItemKind.CASE_LEAD && role === Role.SECRETARY) throw new HttpError("مسؤولية القضية تُسلَّم لمحامٍ، لا لسكرتير.");
    if (item.kind === HandoverItemKind.CASE_TRAINEE && role !== Role.TRAINEE_LAWYER) throw new HttpError("خانة المتدرب في القضية تُسلَّم لمحامٍ متدرب.");
  }
  const handover = await withDatabaseAccess(user, async (tx) => {
    const created = await tx.handover.create({
      data: {
        fromUserId: input.fromUserId, reason: input.reason, note: input.note, createdById: user.id,
        startsOn: input.startsOn ? new Date(input.startsOn) : undefined, endsOn: input.endsOn ? new Date(input.endsOn) : undefined,
      },
    });
    for (const item of input.items) {
      let label: string;
      let caseId: string | null = null;
      if (item.kind === HandoverItemKind.TASK) {
        const task = await tx.task.findFirst({ where: { id: item.entityId, assigneeId: input.fromUserId, deletedAt: null, completedAt: null }, select: { id: true, title: true, caseId: true } });
        if (!task) throw new HttpError("إحدى المهام لم تعد مفتوحة على هذا الموظف. حدّث الصفحة.", 409);
        await tx.task.update({ where: { id: task.id }, data: { assigneeId: item.toUserId } });
        label = `مهمة: ${task.title}`;
        caseId = task.caseId;
      } else {
        const field = item.kind === HandoverItemKind.CASE_LEAD ? "assignedLawyerId" : "traineeLawyerId";
        const legalCase = await tx.legalCase.findFirst({ where: { id: item.entityId, deletedAt: null, [field]: input.fromUserId }, select: { id: true, caseNumber: true, title: true } });
        if (!legalCase) throw new HttpError("إحدى القضايا لم تعد على هذا الموظف. حدّث الصفحة.", 409);
        await tx.legalCase.update({ where: { id: legalCase.id }, data: { [field]: item.toUserId } });
        label = `${item.kind === HandoverItemKind.CASE_LEAD ? "قضية" : "متابعة متدرب"}: ${legalCase.caseNumber} — ${legalCase.title}`;
        caseId = legalCase.id;
      }
      await tx.handoverItem.create({ data: { handoverId: created.id, kind: item.kind, entityId: item.entityId, caseId, label, toUserId: item.toUserId } });
      if (caseId) await tx.auditLog.create({ data: { userId: user.id, caseId, action: "HANDOVER_ITEM", entityType: "Handover", entityId: created.id, details: { kind: item.kind, toUserId: item.toUserId } } });
    }
    return created;
  });
  if (input.deactivate && input.reason === HandoverReason.DEPARTURE) {
    await prisma.user.update({ where: { id: input.fromUserId }, data: { active: false } });
    await prisma.session.deleteMany({ where: { userId: input.fromUserId } });
  }
  await logAudit(user, "HANDOVER_DONE", "Handover", handover.id, { items: input.items.length, reason: input.reason, deactivated: Boolean(input.deactivate) });
  return NextResponse.json({ handover }, { status: 201 });
});

/** A receiver confirms they took over an item. */
export const PATCH = route(staffRoles, async (user, request) => {
  const id = requireId(request);
  const item = await withDatabaseAccess(user, async (tx) => {
    const existing = await tx.handoverItem.findFirst({ where: { id, toUserId: user.id } });
    if (!existing) throw new HttpError("البند غير موجود.", 404);
    return existing.acknowledgedAt ? existing : tx.handoverItem.update({ where: { id }, data: { acknowledgedAt: new Date() } });
  });
  await logAudit(user, "HANDOVER_ACKNOWLEDGED", "HandoverItem", id, undefined, item.caseId ?? undefined);
  return { item };
});
