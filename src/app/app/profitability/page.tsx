"use client";

import Link from "next/link";
import { useState } from "react";
import { caseStatuses, Empty, Loader, money, PageHead, Pill, useData } from "@/components/ui";

type Row = { id: string; caseNumber: string; title: string; client: string; lawyer: string; status: string; archived: boolean; fees: number | null; estimatedMinutes: number | null; minutes: number; collected: number; expenses: number; hours: number; net: number; perHour: number | null; overrunPercent: number | null; overEstimate: boolean };
type Summary = { cases: number; hours: number; net: number; perHour: number | null; overEstimate: number; withoutEstimate: number };

export default function ProfitabilityPage() {
  const { data, error, reload } = useData<{ rows: Row[]; summary: Summary }>("/api/profitability");
  const [filter, setFilter] = useState<"worked" | "over" | "all">("worked");
  const rows = (data?.rows ?? []).filter((row) => filter === "all" || (filter === "over" ? row.overEstimate : row.minutes > 0));
  return (
    <>
      <PageHead title="ربحية القضايا" subtitle="الأتعاب المحصلة ناقص المصاريف غير المفوترة، مقسومة على ساعات العمل المسجلة. الأقل ربحاً أولاً." />
      {!data ? <Loader error={error} retry={reload} /> : (
        <>
          <dl className="money-facts card">
            <div><dt>ساعات مسجلة</dt><dd>{data.summary.hours}</dd></div>
            <div><dt>صافي المحصل</dt><dd>{money(data.summary.net)}</dd></div>
            <div><dt>متوسط الساعة</dt><dd>{data.summary.perHour === null ? "—" : money(data.summary.perHour)}</dd></div>
            <div><dt>تجاوزت التقدير</dt><dd>{data.summary.overEstimate}</dd></div>
          </dl>
          {data.summary.withoutEstimate > 0 && <p className="form-note">{data.summary.withoutEstimate} قضية بلا تقدير وقت. أضفه من «تعديل» في صفحة القضية لتظهر في مقارنة التجاوز.</p>}
          <div className="tabs">
            <button className={filter === "worked" ? "active" : ""} onClick={() => setFilter("worked")}>عليها ساعات</button>
            <button className={filter === "over" ? "active" : ""} onClick={() => setFilter("over")}>تجاوزت التقدير</button>
            <button className={filter === "all" ? "active" : ""} onClick={() => setFilter("all")}>الكل</button>
          </div>
          {rows.length === 0 ? <Empty title="لا قضايا هنا" hint="سجّل ساعات العمل من صفحة القضية لتُحسب الربحية." /> : (
            <div className="table-wrap card"><table>
              <thead><tr><th>القضية</th><th>المحامي</th><th>الساعات</th><th>التقدير</th><th>المحصل</th><th>مصاريف</th><th>الصافي</th><th>للساعة</th></tr></thead>
              <tbody>{rows.map((row) => (
                <tr key={row.id}>
                  <td><Link href={`/app/cases/${row.id}`}>{row.caseNumber}</Link><small className="muted"> {row.client} · {row.archived ? "مؤرشفة" : caseStatuses[row.status]}</small></td>
                  <td>{row.lawyer}</td>
                  <td>{row.hours}</td>
                  <td>{row.estimatedMinutes ? <>{Math.round(row.estimatedMinutes / 60)} س {row.overrunPercent !== null && <Pill tone={row.overEstimate ? "bad" : "good"}>{row.overrunPercent > 0 ? "+" : ""}{row.overrunPercent}%</Pill>}</> : "—"}</td>
                  <td>{money(row.collected)}</td><td>{money(row.expenses)}</td><td>{money(row.net)}</td>
                  <td><b>{row.perHour === null ? "—" : money(row.perHour)}</b></td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </>
      )}
    </>
  );
}
