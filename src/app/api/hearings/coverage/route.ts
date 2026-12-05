import { NextResponse } from "next/server";
import { CoverageStatus, Role } from "@prisma/client";
import { z } from "zod";
import { HttpError, parseBody, requireId, route, staffRoles } from "@/lib/api";
import { logAudit, withDatabaseAccess } from "@/lib/auth";
import { addDays, ammanDayStart } from "@/lib/dates";
import { clashesFor, staffNames, type CoverageDetails } from "@/lib/office-data";
import { prisma } from "@/lib/prisma";
import { courtPlace } from "@/lib/workflows";

const createSchema = z.object({ hearingId: z.string().min(1), toUserId: z.string().min(1), note: z.string().trim().max(500).optional() });
const answerSchema = z.object({ accept: z.boolean() });

/** Clashes in the next weeks, and the coverage requests the user sent, received or (for the office) all of them. */
export const GET = route(staffRoles, async (user, request) => {
  const days = Math.min(Number(request.nextUrl.searchParams.get("days") ?? 30) || 30, 90);
  const from = ammanDayStart();
  const office = user.role !== Role.TRAINEE_LAWYER;
  const data = await withDatabaseAccess(user, async (tx) => ({
    clashes: await clashesFor(tx, from, addDays(from, days), office ? undefined : user.id),
    requests: await tx.hearingCoverage.findMany({
      where: { status: { in: [CoverageStatus.PENDING, CoverageStatus.ACCEPTED, CoverageStatus.DECLINED] }, createdAt: { gte: addDays(from, -60) } },
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
  }));
  const names = await staffNames(data.requests.flatMap((item) => [item.fromUserId, item.toUserId, item.requestedById]));
  return {
    clashes: data.clashes,
    requests: data.requests.map((item) => ({
      ...item,
      fromName: names.get(item.fromUserId) ?? "—", toName: names.get(item.toUserId) ?? "—", requestedByName: names.get(item.requestedById) ?? "—",
      mine: item.toUserId === user.id,
    })),
  };
});

/** Asks a colleague to attend one hearing. The office, or the lawyer due to attend, may ask. */
export const POST = route(staffRoles, async (user, request) => {
  const input = await parseBody(request, createSchema, "اختر الجلسة والزميل.");
  const colleague = await prisma.user.findFirst({ where: { id: input.toUserId, active: true, role: { in: [Role.SENIOR_LAWYER, Role.TRAINEE_LAWYER] } }, select: { id: true, name: true } });
  if (!colleague) throw new HttpError("الزميل المختار غير متاح لحضور الجلسات.");
  const coverage = await withDatabaseAccess(user, async (tx) => {
    const hearing = await tx.hearing.findFirst({
      where: { id: input.hearingId, deletedAt: null },
      select: {
        id: true, caseId: true, startsAt: true, purpose: true, courtroom: true,
        legalCase: { select: { caseNumber: true, title: true, assignedLawyerId: true, mojCourt: true, court: true, courtCity: true } },
        coverages: { where: { status: { in: [CoverageStatus.PENDING, CoverageStatus.ACCEPTED] } }, select: { id: true } },
      },
    });
    if (!hearing) throw new HttpError("الجلسة غير موجودة أو غير متاحة لك.", 404);
    if (hearing.coverages.length) throw new HttpError("لهذه الجلسة طلب تغطية قائم. ألغه أولاً لطلب زميل آخر.", 409);
    const fromUserId = hearing.legalCase.assignedLawyerId;
    if (user.role === Role.TRAINEE_LAWYER && user.id !== fromUserId) throw new HttpError("يطلب التغطية المحامي المسؤول عن الجلسة أو إدارة المكتب.", 403);
    if (colleague.id === fromUserId) throw new HttpError("اختر زميلاً غير المحامي المسؤول عن الجلسة.");
    const details: CoverageDetails = {
      caseNumber: hearing.legalCase.caseNumber, caseTitle: hearing.legalCase.title, startsAt: hearing.startsAt.toISOString(),
      place: courtPlace(hearing.legalCase).label, purpose: hearing.purpose, courtroom: hearing.courtroom,
    };
    return tx.hearingCoverage.create({
      data: { hearingId: hearing.id, caseId: hearing.caseId, fromUserId, toUserId: colleague.id, requestedById: user.id, note: input.note, details },
    });
  });
  await logAudit(user, "HEARING_COVERAGE_REQUESTED", "HearingCoverage", coverage.id, { to: colleague.name }, coverage.caseId);
  return NextResponse.json({ coverage }, { status: 201 });
});

/** The colleague accepts or declines; only they can answer. */
export const PATCH = route(staffRoles, async (user, request) => {
  const id = requireId(request);
  const { accept } = await parseBody(request, answerSchema, "حدد القبول أو الاعتذار.");
  const coverage = await withDatabaseAccess(user, async (tx) => {
    const existing = await tx.hearingCoverage.findFirst({ where: { id, status: CoverageStatus.PENDING } });
    if (!existing) throw new HttpError("الطلب غير موجود أو تمت الإجابة عليه.", 404);
    if (existing.toUserId !== user.id) throw new HttpError("يجيب على الطلب الزميل المطلوب منه الحضور فقط.", 403);
    return tx.hearingCoverage.update({ where: { id }, data: { status: accept ? CoverageStatus.ACCEPTED : CoverageStatus.DECLINED, respondedAt: new Date() } });
  });
  await logAudit(user, accept ? "HEARING_COVERAGE_ACCEPTED" : "HEARING_COVERAGE_DECLINED", "HearingCoverage", id, undefined, coverage.caseId);
  return { coverage };
});

export const DELETE = route(staffRoles, async (user, request) => {
  const id = requireId(request);
  const coverage = await withDatabaseAccess(user, async (tx) => {
    const existing = await tx.hearingCoverage.findFirst({ where: { id, status: { in: [CoverageStatus.PENDING, CoverageStatus.ACCEPTED] } } });
    if (!existing) throw new HttpError("الطلب غير موجود.", 404);
    if (user.role === Role.TRAINEE_LAWYER && ![existing.requestedById, existing.fromUserId, existing.toUserId].includes(user.id)) throw new HttpError("ليست لديك صلاحية إلغاء هذا الطلب.", 403);
    return tx.hearingCoverage.update({ where: { id }, data: { status: CoverageStatus.CANCELLED, respondedAt: new Date() } });
  });
  await logAudit(user, "HEARING_COVERAGE_CANCELLED", "HearingCoverage", id, undefined, coverage.caseId);
  return { ok: true };
});
