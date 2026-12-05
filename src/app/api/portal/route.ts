import { ReportStatus, Role } from "@prisma/client";
import { route } from "@/lib/api";
import { withDatabaseAccess } from "@/lib/auth";

/** Status and hearings, decisions awaiting the client, and shared monthly reports. No notes, fees or documents. */
export const GET = route([Role.CLIENT], async (user) => {
  const clientId = user.clientId ?? "";
  const data = await withDatabaseAccess(user, async (tx) => {
    const cases = await tx.legalCase.findMany({
      where: { deletedAt: null, clientId },
      select: {
        id: true, caseNumber: true, title: true, status: true, type: true, court: true, courtCity: true,
        hearings: { where: { deletedAt: null }, orderBy: { startsAt: "desc" }, select: { id: true, startsAt: true, purpose: true, courtroom: true } },
      },
      orderBy: { updatedAt: "desc" },
    });
    const approvals = await tx.clientApproval.findMany({
      where: { clientId },
      select: { id: true, kind: true, title: true, body: true, amount: true, status: true, responseNote: true, respondedAt: true, createdAt: true, viewedAt: true, legalCase: { select: { caseNumber: true } } },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    const unseen = approvals.filter((item) => !item.viewedAt && item.status === "PENDING").map((item) => item.id);
    if (unseen.length) await tx.clientApproval.updateMany({ where: { id: { in: unseen } }, data: { viewedAt: new Date() } });
    const reports = await tx.clientReport.findMany({
      where: { clientId, status: ReportStatus.SHARED },
      select: { id: true, month: true, title: true, body: true, sharedAt: true },
      orderBy: { month: "desc" },
      take: 24,
    });
    return { cases, approvals, reports };
  });
  return { name: user.name, ...data };
});
