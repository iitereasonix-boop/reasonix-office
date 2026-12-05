import { Role } from "@prisma/client";
import { route, staffRoles } from "@/lib/api";
import { withDatabaseAccess } from "@/lib/auth";
import { addDays, ammanDayStart } from "@/lib/dates";
import { clashesFor } from "@/lib/office-data";

// Alerts are derived from live records, so one clears itself once its cause is handled.
export const GET = route(staffRoles, async (user) => {
  const notifications = await withDatabaseAccess(user, async (tx) => {
    const now = new Date();
    const start = ammanDayStart(now);
    const tomorrow = addDays(start, 2);
    const appealEnd = addDays(start, 14);
    const seesRequests = user.role !== Role.TRAINEE_LAWYER;

    const hearings = await tx.hearing.findMany({
      where: { deletedAt: null, startsAt: { gte: now, lt: tomorrow }, legalCase: { deletedAt: null } },
      include: { legalCase: { select: { id: true, caseNumber: true } } },
      orderBy: { startsAt: "asc" },
      take: 5,
    });
    const appeals = await tx.judgment.findMany({
      orderBy: { appealDeadline: "asc" },
      where: { deletedAt: null, appealFiledAt: null, appealDeadline: { gte: start, lt: appealEnd }, legalCase: { deletedAt: null } },
      include: { legalCase: { select: { caseNumber: true } } },
      take: 5,
    });
    const overdue = await tx.task.count({ where: { deletedAt: null, completedAt: null, assigneeId: user.id, dueAt: { lt: now } } });
    const pendingDrafts = user.role === Role.SENIOR_LAWYER ? await tx.legalDraft.count({ where: { deletedAt: null, status: "DRAFT" } }) : 0;
    const pendingMessages = user.role === Role.SENIOR_LAWYER ? await tx.message.count({ where: { deletedAt: null, status: "DRAFT" } }) : 0;
    const proposed = user.role === Role.SENIOR_LAWYER ? await tx.judgment.count({ where: { deletedAt: null, proposedDeadline: { not: null }, deadlineConfirmedAt: null } }) : 0;
    const intake = seesRequests ? await tx.intakeItem.count({ where: { status: { in: ["SUGGESTED", "NEEDS_REVIEW"] } } }) : 0;
    const inbound = seesRequests ? await tx.message.count({ where: { deletedAt: null, direction: "INBOUND", createdAt: { gte: addDays(now, -1) } } }) : 0;
    const requests = seesRequests ? await tx.consultationRequest.count({ where: { status: "NEW" } }) : 0;

    // Office workflows.
    const clashes = await clashesFor(tx, start, addDays(start, 14), user.id);
    const coverageAsks = await tx.hearingCoverage.count({ where: { toUserId: user.id, status: "PENDING" } });
    const handedOver = await tx.handoverItem.count({ where: { toUserId: user.id, acknowledgedAt: null } });
    const answered = seesRequests ? await tx.clientApproval.count({ where: { respondedAt: { gte: addDays(now, -3) } } }) : 0;
    const lateFilings = await tx.filing.count({ where: { deletedAt: null, status: "READY", dueAt: { lt: addDays(start, 2) }, legalCase: { deletedAt: null } } });
    const courtChanges = seesRequests ? await tx.courtChange.count({ where: { status: "PENDING" } }) : 0;
    const expiring = await tx.expiringDocument.findMany({ where: { deletedAt: null, responsibleId: user.id, expiresAt: { lt: addDays(start, 90) } }, select: { expiresAt: true, remindDays: true } });
    const renewals = expiring.filter((item) => item.expiresAt.getTime() - now.getTime() <= item.remindDays * 86_400_000).length;
    const correspondentReports = seesRequests ? await tx.correspondentAssignment.count({ where: { status: "DONE", resultAt: { gte: addDays(now, -3) } } }) : 0;
    const reportsToApprove = user.role === Role.SENIOR_LAWYER ? await tx.clientReport.count({ where: { status: "DRAFT", createdById: { not: user.id } } }) : 0;
    const watches = await tx.lawWatch.findMany({ where: { userId: user.id }, select: { lastSeenAt: true, source: { select: { id: true, title: true, revisions: { orderBy: { detectedAt: "desc" }, take: 1, select: { detectedAt: true } } } } } });
    const lawChanges = watches.filter((watch) => watch.source.revisions[0] && watch.source.revisions[0].detectedAt > watch.lastSeenAt);

    return [
      ...clashes.slice(0, 3).map((clash) => ({ id: `c-${clash.first.hearingId}-${clash.second.hearingId}`, tone: "critical", title: `تضارب جلستين: ${clash.first.caseNumber} و${clash.second.caseNumber} بفارق ${clash.minutesApart} دقيقة`, at: clash.first.startsAt, href: "/app/hearings/clashes" })),
      ...(coverageAsks ? [{ id: "coverage", tone: "warning", title: `${coverageAsks} طلب تغطية جلسة بانتظار تأكيدك`, at: null, href: "/app/hearings/clashes" }] : []),
      ...(handedOver ? [{ id: "handover", tone: "warning", title: `${handedOver} ملف أو مهمة سُلّمت لك بانتظار تأكيد الاستلام`, at: null, href: "/app/handover" }] : []),
      ...(courtChanges ? [{ id: "court-changes", tone: "warning", title: `${courtChanges} تحديث من المحكمة بانتظار اعتمادك`, at: null, href: "/app/court-changes" }] : []),
      ...(lateFilings ? [{ id: "filings", tone: "warning", title: `${lateFilings} مذكرة أو طلب جاهز لم يُسجل إيداعه وموعده قريب`, at: null, href: "/app/filings" }] : []),
      ...(answered ? [{ id: "approvals", tone: "info", title: `${answered} رد جديد من الموكلين على طلبات الموافقة`, at: null, href: "/app/cases" }] : []),
      ...(renewals ? [{ id: "expiries", tone: "warning", title: `${renewals} وثيقة تحتاج تجديداً قريباً`, at: null, href: "/app/expiries" }] : []),
      ...(correspondentReports ? [{ id: "correspondents", tone: "info", title: `${correspondentReports} نتيجة جديدة من المحامين المراسلين`, at: null, href: "/app/correspondents" }] : []),
      ...(reportsToApprove ? [{ id: "client-reports", tone: "info", title: `${reportsToApprove} تقرير شهري بانتظار اعتمادك`, at: null, href: "/app/client-reports" }] : []),
      ...lawChanges.slice(0, 3).map((watch) => ({ id: `law-${watch.source.id}`, tone: "info", title: `تعديل جديد على ${watch.source.title}`, at: watch.source.revisions[0].detectedAt, href: `/app/library?watch=${watch.source.id}` })),
      ...hearings.map((hearing) => ({ id: `h-${hearing.id}`, tone: "info", title: `جلسة القضية ${hearing.legalCase.caseNumber}`, at: hearing.startsAt, href: `/app/cases/${hearing.legalCase.id}` })),
      ...appeals.map((judgment) => {
        const days = Math.round(((judgment.appealDeadline as Date).getTime() - start.getTime()) / 86_400_000);
        const when = days <= 0 ? "اليوم آخر يوم" : days === 1 ? "غداً آخر يوم" : `باقي ${days} أيام`;
        return { id: `j-${judgment.id}`, tone: days <= 3 ? "critical" : "warning", title: `طعن القضية ${judgment.legalCase.caseNumber}: ${when}`, at: judgment.appealDeadline, href: "/app/judgments" };
      }),
      ...(proposed ? [{ id: "deadlines", tone: "warning", title: `${proposed} موعد طعن مقترح بانتظار تأكيدك`, at: null, href: "/app/judgments" }] : []),
      ...(intake ? [{ id: "intake", tone: "info", title: `${intake} ملف بانتظار مراجعة التوزيع`, at: null, href: "/app/intake" }] : []),
      ...(inbound ? [{ id: "inbound", tone: "info", title: `${inbound} رسالة واردة خلال آخر يوم`, at: null, href: "/app/whatsapp" }] : []),
      ...(requests ? [{ id: "requests", tone: "info", title: `${requests} طلب استشارة جديد`, at: null, href: "/app/consultations" }] : []),
      ...(overdue ? [{ id: "tasks", tone: "warning", title: `${overdue} مهمة متأخرة`, at: null, href: "/app/tasks" }] : []),
      ...(pendingDrafts ? [{ id: "drafts", tone: "info", title: `${pendingDrafts} مسودة قانونية بانتظار الاعتماد`, at: null, href: "/app/documents?tab=drafts" }] : []),
      ...(pendingMessages ? [{ id: "messages", tone: "info", title: `${pendingMessages} رسالة واتساب بانتظار الاعتماد`, at: null, href: "/app/whatsapp" }] : []),
    ];
  });
  return { notifications };
});
