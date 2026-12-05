import { NextResponse } from "next/server";
import { ApprovalStatus, FilingStatus, ReportStatus, Role, type Prisma } from "@prisma/client";
import { z } from "zod";
import { HttpError, officeRoles, parseBody, requireId, route } from "@/lib/api";
import { logAudit, withDatabaseAccess } from "@/lib/auth";
import { addDays, displayDate, displayDateTime } from "@/lib/dates";
import { staffNames } from "@/lib/office-data";
import { office } from "@/lib/office";
import { monthLabel, monthRange } from "@/lib/workflows";

const createSchema = z.object({ clientId: z.string().min(1), month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) });
const updateSchema = z.object({
  body: z.string().trim().min(10).max(50_000).optional(),
  action: z.enum(["approve", "share", "reopen"]).optional(),
});

/** Builds the report from the month's records. The lawyer edits it before approving. */
async function draft(tx: Prisma.TransactionClient, clientId: string, month: string) {
  const { start, end } = monthRange(month);
  const client = await tx.client.findFirst({ where: { id: clientId, deletedAt: null }, select: { name: true } });
  if (!client) throw new HttpError("العميل غير موجود.", 404);
  const cases = await tx.legalCase.findMany({
    where: { clientId, deletedAt: null, createdAt: { lt: end } },
    select: {
      id: true, caseNumber: true, title: true, status: true, createdAt: true,
      updates: { where: { occurredAt: { gte: start, lt: end } }, orderBy: { occurredAt: "asc" }, select: { occurredAt: true, note: true } },
      hearings: { where: { deletedAt: null, startsAt: { gte: start, lt: addDays(end, 60) } }, orderBy: { startsAt: "asc" }, select: { startsAt: true, purpose: true, decision: true } },
      judgments: { where: { deletedAt: null, decidedAt: { gte: start, lt: end } }, select: { title: true, decidedAt: true, summary: true, appealDeadline: true } },
      filings: { where: { deletedAt: null }, select: { title: true, status: true, filedAt: true, dueAt: true } },
      approvals: { where: { OR: [{ status: ApprovalStatus.PENDING }, { respondedAt: { gte: start, lt: end } }] }, select: { title: true, status: true, amount: true } },
    },
    orderBy: { createdAt: "asc" },
  });
  const now = new Date();
  const lines: string[] = [`# تقرير ${monthLabel(month)} — ${client.name}`, "", `أعدّه ${office.name} عن القضايا التي يتابعها المكتب لحسابكم.`, ""];
  const changed: string[] = [];
  const next: string[] = [];
  const decisions: string[] = [];
  for (const item of cases) {
    const head = `القضية ${item.caseNumber} (${item.title})`;
    if (item.createdAt >= start) changed.push(`- ${head}: فُتح الملف بتاريخ ${displayDate(item.createdAt)}.`);
    for (const update of item.updates) changed.push(`- ${head}، ${displayDate(update.occurredAt)}: ${update.note}`);
    for (const hearing of item.hearings.filter((entry) => entry.startsAt < end)) changed.push(`- ${head}: جلسة ${displayDate(hearing.startsAt)}${hearing.decision ? ` — ${hearing.decision}` : hearing.purpose ? ` — ${hearing.purpose}` : ""}.`);
    for (const judgment of item.judgments) changed.push(`- ${head}: صدر ${judgment.title} بتاريخ ${displayDate(judgment.decidedAt)}. ${judgment.summary}`);
    for (const filing of item.filings.filter((entry) => entry.status === FilingStatus.FILED && entry.filedAt && entry.filedAt >= start && entry.filedAt < end)) changed.push(`- ${head}: قُدّمت «${filing.title}» بتاريخ ${displayDate(filing.filedAt as Date)}.`);
    for (const hearing of item.hearings.filter((entry) => entry.startsAt >= end && entry.startsAt >= now)) next.push(`- ${head}: الجلسة القادمة ${displayDateTime(hearing.startsAt)}${hearing.purpose ? ` (${hearing.purpose})` : ""}.`);
    for (const filing of item.filings.filter((entry) => entry.status === FilingStatus.READY)) next.push(`- ${head}: تقديم «${filing.title}»${filing.dueAt ? ` قبل ${displayDate(filing.dueAt)}` : ""}.`);
    for (const judgment of item.judgments.filter((entry) => entry.appealDeadline && entry.appealDeadline >= now)) next.push(`- ${head}: آخر موعد للطعن ${displayDate(judgment.appealDeadline as Date)}.`);
    for (const approval of item.approvals.filter((entry) => entry.status === ApprovalStatus.PENDING)) decisions.push(`- ${head}: ${approval.title}${approval.amount ? ` (${Number(approval.amount).toLocaleString("en-US")} د.أ)` : ""} — بانتظار موافقتكم في بوابة العملاء.`);
  }
  lines.push("## ما تغيّر خلال الشهر", ...(changed.length ? changed : ["- لا تطورات مسجلة خلال الشهر."]), "");
  lines.push("## الخطوات القادمة", ...(next.length ? next : ["- لا مواعيد قادمة مسجلة حالياً."]), "");
  lines.push("## قرارات مطلوبة من الشركة", ...(decisions.length ? decisions : ["- لا قرارات معلّقة حالياً."]), "");
  lines.push("## ملخص الملفات", ...cases.map((item) => `- القضية ${item.caseNumber}: ${item.title}`));
  return { title: `تقرير ${monthLabel(month)} — ${client.name}`, body: lines.join("\n") };
}

export const GET = route(officeRoles, async (user, request) => {
  const id = request.nextUrl.searchParams.get("id");
  const reports = await withDatabaseAccess(user, (tx) =>
    tx.clientReport.findMany({ where: { id: id ?? undefined }, orderBy: [{ month: "desc" }, { updatedAt: "desc" }], take: 200 }),
  );
  if (id && !reports.length) throw new HttpError("التقرير غير موجود.", 404);
  const clients = await withDatabaseAccess(user, (tx) => tx.client.findMany({ where: { id: { in: reports.map((item) => item.clientId) } }, select: { id: true, name: true } }));
  const clientName = new Map(clients.map((client) => [client.id, client.name]));
  const names = await staffNames(reports.flatMap((item) => [item.createdById, item.approvedById]));
  const shaped = reports.map((item) => ({ ...item, clientName: clientName.get(item.clientId) ?? "—", createdByName: names.get(item.createdById) ?? "—", approvedByName: item.approvedById ? names.get(item.approvedById) ?? "—" : null }));
  return id ? { report: shaped[0] } : { reports: shaped };
});

/** Prepares (or rebuilds, while still a draft) the report for one client and month. */
export const POST = route(officeRoles, async (user, request) => {
  const input = await parseBody(request, createSchema, "اختر العميل والشهر.");
  const report = await withDatabaseAccess(user, async (tx) => {
    const existing = await tx.clientReport.findUnique({ where: { clientId_month: input } });
    if (existing && existing.status !== ReportStatus.DRAFT) throw new HttpError("اعتُمد تقرير هذا الشهر. أعد فتحه للتعديل.", 409);
    const content = await draft(tx, input.clientId, input.month);
    return existing
      ? tx.clientReport.update({ where: { id: existing.id }, data: content })
      : tx.clientReport.create({ data: { ...input, ...content, createdById: user.id } });
  });
  await logAudit(user, "CLIENT_REPORT_PREPARED", "ClientReport", report.id, { month: report.month });
  return NextResponse.json({ report }, { status: 201 });
});

/** Edit a draft; approve (lawyer only); share to the portal with a WhatsApp draft; or reopen. */
export const PATCH = route(officeRoles, async (user, request) => {
  const id = requireId(request);
  const input = await parseBody(request, updateSchema, "راجع التقرير.");
  if ((input.action === "approve" || input.action === "reopen") && user.role !== Role.SENIOR_LAWYER) throw new HttpError("يعتمد التقرير المحامي صاحب المكتب.", 403);
  const report = await withDatabaseAccess(user, async (tx) => {
    const existing = await tx.clientReport.findFirst({ where: { id } });
    if (!existing) throw new HttpError("التقرير غير موجود.", 404);
    if (input.body !== undefined && existing.status !== ReportStatus.DRAFT) throw new HttpError("لا يُعدّل تقرير معتمد. أعد فتحه أولاً.", 409);
    if (input.action === "approve") return tx.clientReport.update({ where: { id }, data: { ...(input.body ? { body: input.body } : {}), status: ReportStatus.APPROVED, approvedById: user.id, approvedAt: new Date() } });
    if (input.action === "reopen") return tx.clientReport.update({ where: { id }, data: { status: ReportStatus.DRAFT, approvedById: null, approvedAt: null, sharedAt: null } });
    if (input.action === "share") {
      if (existing.status === ReportStatus.DRAFT) throw new HttpError("يُشارك التقرير بعد اعتماده.", 409);
      const client = await tx.client.findFirst({ where: { id: existing.clientId }, select: { id: true, name: true, whatsappOptOutAt: true } });
      if (client && !client.whatsappOptOutAt) {
        await tx.message.create({ data: { clientId: client.id, body: `السادة ${client.name} المحترمين، تقرير ${monthLabel(existing.month)} عن قضاياكم متاح الآن في بوابة العملاء لدى ${office.name}.`, status: "DRAFT", direction: "OUTBOUND" } });
      }
      return tx.clientReport.update({ where: { id }, data: { status: ReportStatus.SHARED, sharedAt: new Date() } });
    }
    return tx.clientReport.update({ where: { id }, data: { body: input.body } });
  });
  await logAudit(user, `CLIENT_REPORT_${(input.action ?? "edit").toUpperCase()}`, "ClientReport", id, { month: report.month });
  return { report };
});
