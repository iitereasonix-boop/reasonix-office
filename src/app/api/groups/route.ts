import { NextResponse } from "next/server";
import { CaseStatus, Role, TaskPriority, UpdateKind } from "@prisma/client";
import { z } from "zod";
import { HttpError, parseBody, requireId, route, staffRoles } from "@/lib/api";
import { logAudit, withDatabaseAccess } from "@/lib/auth";

const createSchema = z.object({ name: z.string().trim().min(2).max(160), clientId: z.string().min(1), description: z.string().trim().max(1000).optional(), caseIds: z.array(z.string()).max(1000).default([]) });
const membersSchema = z.object({ add: z.array(z.string()).max(1000).default([]), remove: z.array(z.string()).max(1000).default([]) });
const bulkSchema = z.object({
  caseIds: z.array(z.string()).min(1).max(1000),
  update: z.object({ kind: z.nativeEnum(UpdateKind), note: z.string().trim().min(3).max(3000), status: z.nativeEnum(CaseStatus).optional() }).optional(),
  message: z.object({ body: z.string().trim().min(5).max(1500) }).optional(),
  task: z.object({ title: z.string().trim().min(2).max(200), dueAt: z.string().datetime().optional(), assigneeId: z.string().optional() }).optional(),
}).refine((value) => value.update || value.message || value.task, "اختر إجراءً واحداً على الأقل.");

/** Without id: all groups with their size. With id: the group's cases, for review and bulk action. */
export const GET = route(staffRoles, async (user, request) => {
  const id = request.nextUrl.searchParams.get("id");
  return withDatabaseAccess(user, async (tx) => {
    if (!id) {
      const groups = await tx.caseGroup.findMany({ where: { deletedAt: null }, include: { _count: { select: { cases: { where: { deletedAt: null } } } } }, orderBy: { createdAt: "desc" } });
      const clients = await tx.client.findMany({ where: { id: { in: groups.map((group) => group.clientId) } }, select: { id: true, name: true } });
      const names = new Map(clients.map((client) => [client.id, client.name]));
      return { groups: groups.map((group) => ({ ...group, clientName: names.get(group.clientId) ?? "—" })) };
    }
    const group = await tx.caseGroup.findFirst({
      where: { id, deletedAt: null },
      include: {
        cases: {
          where: { deletedAt: null },
          orderBy: { caseNumber: "asc" },
          select: {
            id: true, caseNumber: true, title: true, status: true, updatedAt: true,
            hearings: { where: { deletedAt: null, startsAt: { gte: new Date() } }, orderBy: { startsAt: "asc" }, take: 1, select: { startsAt: true } },
            updates: { orderBy: { occurredAt: "desc" }, take: 1, select: { occurredAt: true, note: true } },
          },
        },
      },
    });
    if (!group) throw new HttpError("المجموعة غير موجودة.", 404);
    const candidates = await tx.legalCase.findMany({ where: { clientId: group.clientId, deletedAt: null, groupId: null }, select: { id: true, caseNumber: true, title: true } });
    return { group, candidates };
  });
});

/** Creates a group of one client's cases; ?action=bulk applies one action to many cases, each logged on its own file. */
export const POST = route(staffRoles, async (user, request) => {
  if (request.nextUrl.searchParams.get("action") === "bulk") {
    if (user.role === Role.TRAINEE_LAWYER) throw new HttpError("الإجراءات الجماعية لإدارة المكتب.", 403);
    const input = await parseBody(request, bulkSchema, "اختر الملفات والإجراء.");
    if (input.update?.status && user.role !== Role.SENIOR_LAWYER) throw new HttpError("تغيير حالة القضايا للمحامي صاحب المكتب.", 403);
    const done = await withDatabaseAccess(user, async (tx) => {
      const cases = await tx.legalCase.findMany({ where: { id: { in: input.caseIds }, deletedAt: null }, select: { id: true, caseNumber: true, clientId: true, client: { select: { name: true, whatsappOptOutAt: true } } } });
      if (cases.length !== input.caseIds.length) throw new HttpError("بعض الملفات غير متاحة لك.", 404);
      let messages = 0;
      for (const item of cases) {
        if (input.update) {
          await tx.caseUpdate.create({ data: { caseId: item.id, kind: input.update.kind, occurredAt: new Date(), note: input.update.note, createdById: user.id } });
          if (input.update.status) await tx.legalCase.update({ where: { id: item.id }, data: { status: input.update.status } });
        }
        if (input.message && !item.client.whatsappOptOutAt) {
          const body = input.message.body.replaceAll("{{client_name}}", item.client.name).replaceAll("{{case_number}}", item.caseNumber);
          await tx.message.create({ data: { clientId: item.clientId, caseId: item.id, body, status: "DRAFT", direction: "OUTBOUND" } });
          messages += 1;
        }
        if (input.task) await tx.task.create({ data: { title: `${input.task.title} — ${item.caseNumber}`.slice(0, 200), caseId: item.id, assigneeId: input.task.assigneeId || user.id, dueAt: input.task.dueAt ? new Date(input.task.dueAt) : undefined, priority: TaskPriority.NORMAL } });
        await tx.auditLog.create({ data: { userId: user.id, caseId: item.id, action: "BULK_ACTION", entityType: "LegalCase", entityId: item.id, details: { update: Boolean(input.update), message: Boolean(input.message), task: Boolean(input.task) } } });
      }
      return { cases: cases.length, messages };
    });
    return done;
  }
  if (user.role !== Role.SENIOR_LAWYER) throw new HttpError("إنشاء المجموعات للمحامي صاحب المكتب.", 403);
  const input = await parseBody(request, createSchema, "اكتب اسم المجموعة واختر الموكل.");
  const group = await withDatabaseAccess(user, async (tx) => {
    if (!(await tx.client.findFirst({ where: { id: input.clientId, deletedAt: null }, select: { id: true } }))) throw new HttpError("العميل غير موجود.", 404);
    const { caseIds, ...data } = input;
    const created = await tx.caseGroup.create({ data: { ...data, createdById: user.id } });
    if (caseIds.length) await tx.legalCase.updateMany({ where: { id: { in: caseIds }, clientId: input.clientId, deletedAt: null }, data: { groupId: created.id } });
    return created;
  });
  await logAudit(user, "CASE_GROUP_CREATED", "CaseGroup", group.id, { name: group.name, cases: input.caseIds.length });
  return NextResponse.json({ group }, { status: 201 });
});

export const PATCH = route([Role.SENIOR_LAWYER], async (user, request) => {
  const id = requireId(request);
  const input = await parseBody(request, membersSchema, "اختر الملفات.");
  const changed = await withDatabaseAccess(user, async (tx) => {
    const group = await tx.caseGroup.findFirst({ where: { id, deletedAt: null } });
    if (!group) throw new HttpError("المجموعة غير موجودة.", 404);
    const added = (await tx.legalCase.updateMany({ where: { id: { in: input.add }, clientId: group.clientId, deletedAt: null }, data: { groupId: id } })).count;
    const removed = (await tx.legalCase.updateMany({ where: { id: { in: input.remove }, groupId: id }, data: { groupId: null } })).count;
    return { added, removed };
  });
  await logAudit(user, "CASE_GROUP_UPDATED", "CaseGroup", id, changed);
  return changed;
});
