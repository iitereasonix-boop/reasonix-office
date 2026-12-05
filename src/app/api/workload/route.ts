import { CaseStatus, FilingStatus, Role } from "@prisma/client";
import { officeRoles, route } from "@/lib/api";
import { withDatabaseAccess } from "@/lib/auth";
import { addDays, ammanDayStart } from "@/lib/dates";
import { attendances } from "@/lib/office-data";
import { prisma } from "@/lib/prisma";
import { workload } from "@/lib/workflows";

/**
 * Each lawyer's next two weeks: hearings they attend, appeal deadlines and filings due on their
 * cases, and open tasks, turned into estimated hours against what two weeks can hold.
 */
export const GET = route(officeRoles, async (user) => {
  const from = ammanDayStart();
  const to = addDays(from, 14);
  const lawyers = await prisma.user.findMany({ where: { active: true, role: { in: [Role.SENIOR_LAWYER, Role.TRAINEE_LAWYER] } }, select: { id: true, name: true, role: true }, orderBy: { name: "asc" } });
  const data = await withDatabaseAccess(user, async (tx) => ({
    hearings: await attendances(tx, from, to),
    cases: await tx.legalCase.findMany({ where: { deletedAt: null, archivedAt: null, status: { not: CaseStatus.CLOSED } }, select: { id: true, assignedLawyerId: true, traineeLawyerId: true } }),
    deadlines: await tx.judgment.findMany({ where: { deletedAt: null, appealFiledAt: null, appealDeadline: { gte: from, lt: to }, legalCase: { deletedAt: null } }, select: { caseId: true, appealDeadline: true } }),
    filings: await tx.filing.findMany({ where: { deletedAt: null, status: FilingStatus.READY, OR: [{ dueAt: null }, { dueAt: { lt: to } }], legalCase: { deletedAt: null } }, select: { caseId: true, dueAt: true } }),
    tasks: await tx.task.findMany({ where: { deletedAt: null, completedAt: null, OR: [{ dueAt: null }, { dueAt: { lt: to } }] }, select: { assigneeId: true, estimatedMinutes: true, dueAt: true } }),
  }));
  const leadOf = new Map(data.cases.map((item) => [item.id, item.assignedLawyerId]));
  const openCases = (id: string) => data.cases.filter((item) => item.assignedLawyerId === id || item.traineeLawyerId === id).length;
  const people = lawyers.map((lawyer) => {
    const hearings = data.hearings.filter((item) => item.attendeeId === lawyer.id);
    const deadlines = data.deadlines.filter((item) => leadOf.get(item.caseId) === lawyer.id);
    const filings = data.filings.filter((item) => leadOf.get(item.caseId) === lawyer.id);
    const tasks = data.tasks.filter((item) => item.assigneeId === lawyer.id);
    const load = workload({ hearings: hearings.length, tasks, filings: filings.length, deadlines: deadlines.length });
    // Busiest days, so a new hearing is not booked on top of them.
    const perDay = new Map<string, number>();
    for (const hearing of hearings) {
      const day = hearing.startsAt.toLocaleDateString("en-CA", { timeZone: "Asia/Amman" });
      perDay.set(day, (perDay.get(day) ?? 0) + 1);
    }
    return {
      ...lawyer, openCases: openCases(lawyer.id), hearings: hearings.length, deadlines: deadlines.length, filings: filings.length, tasks: tasks.length,
      ...load, busyDays: [...perDay].filter(([, count]) => count >= 2).map(([day, count]) => ({ day, count })),
    };
  });
  return { from, to, people: people.sort((a, b) => a.percent - b.percent) };
});
