import { Role } from "@prisma/client";
import { route } from "@/lib/api";
import { withDatabaseAccess } from "@/lib/auth";
import { profitability } from "@/lib/workflows";

/** Per case: hours logged, expenses, money collected, fees collected per hour, and overruns against the estimate. */
export const GET = route([Role.SENIOR_LAWYER], async (user) => {
  const cases = await withDatabaseAccess(user, (tx) =>
    tx.legalCase.findMany({
      where: { deletedAt: null },
      select: {
        id: true, caseNumber: true, title: true, status: true, fees: true, estimatedMinutes: true, archivedAt: true,
        client: { select: { name: true } },
        assignedLawyer: { select: { name: true } },
        timeEntries: { select: { minutes: true } },
        expenses: { select: { amount: true, invoiceId: true, billable: true } },
        invoices: { where: { deletedAt: null }, select: { amount: true, payments: { select: { amount: true } } } },
      },
    }),
  );
  const rows = cases.map((item) => {
    const minutes = item.timeEntries.reduce((sum, entry) => sum + entry.minutes, 0);
    const expenses = item.expenses.reduce((sum, entry) => sum + Number(entry.amount), 0);
    const billedExpenses = item.expenses.filter((entry) => entry.invoiceId).reduce((sum, entry) => sum + Number(entry.amount), 0);
    const collected = item.invoices.flatMap((invoice) => invoice.payments).reduce((sum, payment) => sum + Number(payment.amount), 0);
    const billed = item.invoices.reduce((sum, invoice) => sum + Number(invoice.amount), 0);
    return {
      id: item.id, caseNumber: item.caseNumber, title: item.title, client: item.client.name, lawyer: item.assignedLawyer.name, status: item.status, archived: Boolean(item.archivedAt),
      fees: item.fees ? Number(item.fees) : null, estimatedMinutes: item.estimatedMinutes, minutes, expenses, collected, billed,
      ...profitability({ minutes, estimatedMinutes: item.estimatedMinutes, collected, expenses, billedExpenses }),
    };
  });
  const worked = rows.filter((row) => row.minutes > 0);
  const totalMinutes = worked.reduce((sum, row) => sum + row.minutes, 0);
  const totalNet = worked.reduce((sum, row) => sum + row.net, 0);
  return {
    rows: rows.sort((a, b) => (a.perHour ?? Infinity) - (b.perHour ?? Infinity)),
    summary: {
      cases: rows.length, hours: Math.round(totalMinutes / 6) / 10, net: Math.round(totalNet * 100) / 100,
      perHour: totalMinutes ? Math.round((totalNet / (totalMinutes / 60)) * 100) / 100 : null,
      overEstimate: rows.filter((row) => row.overEstimate).length, withoutEstimate: rows.filter((row) => !row.estimatedMinutes).length,
    },
  };
});
