// Shared reads for the office workflows. Every function runs inside the caller's RLS transaction.
import { createHash } from "node:crypto";
import { CoverageStatus, type Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { courtPlace, findClashes, type Attendance } from "@/lib/workflows";

/** Staff names by id. The User table holds no case data, so it is read outside RLS like /api/team. */
export async function staffNames(ids: (string | null | undefined)[]) {
  const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (!wanted.length) return new Map<string, string>();
  const users = await prisma.user.findMany({ where: { id: { in: wanted } }, select: { id: true, name: true } });
  return new Map(users.map((user) => [user.id, user.name]));
}

export type CoverageDetails = { caseNumber: string; caseTitle: string; startsAt: string; place: string; purpose: string | null; courtroom: string | null };

/**
 * Who attends each hearing in the range: the colleague who accepted to cover it, otherwise the
 * case's lawyer. Hearings a person covers on a case they cannot open come from the request snapshot.
 */
export async function attendances(tx: Prisma.TransactionClient, from: Date, to: Date) {
  const hearings = await tx.hearing.findMany({
    where: { deletedAt: null, startsAt: { gte: from, lt: to }, legalCase: { deletedAt: null, archivedAt: null } },
    select: {
      id: true, startsAt: true, caseId: true,
      legalCase: { select: { caseNumber: true, assignedLawyerId: true, mojCourt: true, court: true, courtCity: true } },
      coverages: { where: { status: CoverageStatus.ACCEPTED }, select: { toUserId: true } },
    },
  });
  const list: Attendance[] = hearings.map((hearing) => {
    const { place, label } = courtPlace(hearing.legalCase);
    return {
      hearingId: hearing.id, caseId: hearing.caseId, caseNumber: hearing.legalCase.caseNumber, startsAt: hearing.startsAt,
      attendeeId: hearing.coverages[0]?.toUserId ?? hearing.legalCase.assignedLawyerId, place, placeLabel: label,
    };
  });
  const seen = new Set(list.map((item) => item.hearingId));
  const covered = await tx.hearingCoverage.findMany({ where: { status: CoverageStatus.ACCEPTED }, select: { hearingId: true, caseId: true, toUserId: true, details: true } });
  for (const item of covered) {
    if (seen.has(item.hearingId)) continue;
    const details = item.details as CoverageDetails;
    const startsAt = new Date(details.startsAt);
    if (startsAt < from || startsAt >= to) continue;
    const { place, label } = courtPlace({ mojCourt: details.place });
    list.push({ hearingId: item.hearingId, caseId: item.caseId, caseNumber: details.caseNumber, startsAt, attendeeId: item.toUserId, place, placeLabel: label });
  }
  return list;
}

export async function clashesFor(tx: Prisma.TransactionClient, from: Date, to: Date, onlyUserId?: string) {
  const list = await attendances(tx, from, to);
  const clashes = findClashes(list).filter((clash) => !onlyUserId || clash.attendeeId === onlyUserId);
  const names = await staffNames(clashes.map((clash) => clash.attendeeId));
  return clashes.map((clash) => ({ ...clash, attendeeName: names.get(clash.attendeeId) ?? "—" }));
}

export { randomBytes } from "node:crypto";

/** Outside links carry a random token; only its hash is stored. */
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
