"use client";

import { use } from "react";
import { PrintSheet } from "@/components/PrintSheet";
import { formatDate, formatDateTime, money, useData } from "@/components/ui";

type Line = { on: string; description: string; days: number; interest: number; charge: number; payment: number; toFees: number; toInterest: number; toPrincipal: number; balance: number };
type Statement = {
  asOf: string; total: string; approvedAt: string; approvedByName: string;
  lines: { lines: Line[]; totals: { principal: number; interest: number; fees: number; total: number; paid: number }; principal: number; annualRate: number; rateBasis: string | null };
  claim: { title: string; startsOn: string; legalCase: { caseNumber: string; title: string; client: { name: string } } };
};

/** An approved claim statement exactly as the lawyer approved it; it cannot change afterwards. */
export default function ClaimStatementPrint({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data, error } = useData<{ statement: Statement }>(`/api/claims?statement=${id}`);
  const item = data?.statement;
  return (
    <PrintSheet title="كشف احتساب مطالبة" ready={Boolean(item)} error={error}>
      {item && (
        <>
          <h1>كشف احتساب: {item.claim.title}</h1>
          <p>القضية {item.claim.legalCase.caseNumber} — {item.claim.legalCase.title} · الموكل {item.claim.legalCase.client.name}<br />
            أصل الدين {money(item.lines.principal)} مستحق منذ {formatDate(item.claim.startsOn)} · فائدة بسيطة {item.lines.annualRate}% سنوياً{item.lines.rateBasis ? ` (${item.lines.rateBasis})` : ""} · الكشف بتاريخ {formatDate(item.asOf)}</p>
          <table>
            <thead><tr><th>التاريخ</th><th>البيان</th><th>أيام</th><th>فائدة</th><th>إضافة</th><th>دفعة</th><th>رسوم/فائدة/أصل</th><th>الرصيد</th></tr></thead>
            <tbody>{item.lines.lines.map((line, index) => (
              <tr key={index}><td>{formatDate(line.on)}</td><td>{line.description}</td><td>{line.days || "—"}</td><td>{line.interest ? money(line.interest) : "—"}</td><td>{line.charge ? money(line.charge) : "—"}</td><td>{line.payment ? money(line.payment) : "—"}</td><td>{line.payment ? `${money(line.toFees)} / ${money(line.toInterest)} / ${money(line.toPrincipal)}` : "—"}</td><td>{money(line.balance)}</td></tr>
            ))}</tbody>
          </table>
          <table style={{ marginTop: 14 }}><tbody>
            <tr><th>الأصل المتبقي</th><td>{money(item.lines.totals.principal)}</td></tr>
            <tr><th>الفائدة المستحقة</th><td>{money(item.lines.totals.interest)}</td></tr>
            <tr><th>الرسوم والمصاريف</th><td>{money(item.lines.totals.fees)}</td></tr>
            <tr><th>المدفوع</th><td>{money(item.lines.totals.paid)}</td></tr>
            <tr><th>الإجمالي المطالب به</th><td><b>{money(item.total)}</b></td></tr>
          </tbody></table>
          <p>اعتمده المحامي {item.approvedByName} في {formatDateTime(item.approvedAt)}.</p>
          <div className="print-sign"><div>توقيع المحامي</div><div>ختم المكتب</div></div>
        </>
      )}
    </PrintSheet>
  );
}
