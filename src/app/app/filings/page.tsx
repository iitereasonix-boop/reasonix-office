"use client";

import Link from "next/link";
import { useState } from "react";
import { filingKinds, filingStatuses } from "@/components/workflow-labels";
import { Empty, formatDate, Loader, PageHead, Pill, useData } from "@/components/ui";

type Filing = { id: string; title: string; kind: string; status: string; dueAt: string | null; filedAt: string | null; incomingNumber: string | null; receiptDocumentId: string | null; filedByName: string | null; legalCase: { id: string; caseNumber: string } };

export default function FilingsPage() {
  const [status, setStatus] = useState("READY");
  const { data, error, reload } = useData<{ filings: Filing[]; untracked: { id: string; title: string; legalCase: { id: string; caseNumber: string } }[] }>("/api/filings");
  const now = Date.now();
  const shown = (data?.filings ?? []).filter((item) => !status || item.status === status);
  return (
    <>
      <PageHead title="الإيداعات لدى المحاكم" subtitle="كل مذكرة أو طلب: هل قُدّم، تاريخ التقديم، رقم الوارد وإيصال التقديم. تُسجَّل من صفحة القضية." />
      {data && data.untracked.length > 0 && (
        <div className="notice notice-gold">مسودات معتمدة لم يُسجَّل إيداعها: {data.untracked.map((draft) => <Link key={draft.id} className="link-btn" href={`/app/cases/${draft.legalCase.id}`}>{draft.legalCase.caseNumber}: {draft.title}</Link>)}</div>
      )}
      <div className="tabs">{[["", "الكل"], ...Object.entries(filingStatuses)].map(([key, label]) => <button key={key} className={status === key ? "active" : ""} onClick={() => setStatus(key)}>{label}</button>)}</div>
      {!data ? <Loader error={error} retry={reload} /> : shown.length === 0 ? <Empty title="لا توجد إيداعات بهذه الحالة" /> : (
        <div className="table-wrap card"><table>
          <thead><tr><th>المذكرة</th><th>القضية</th><th>الحالة</th><th>آخر موعد</th><th>الإيداع</th><th>الإيصال</th></tr></thead>
          <tbody>{shown.map((item) => {
            const late = item.status === "READY" && item.dueAt && new Date(item.dueAt).getTime() < now;
            return (
              <tr key={item.id}>
                <td>{filingKinds[item.kind]}: {item.title}</td>
                <td><Link href={`/app/cases/${item.legalCase.id}`}>{item.legalCase.caseNumber}</Link></td>
                <td><Pill tone={item.status === "FILED" ? "good" : late ? "bad" : item.status === "READY" ? "warn" : "neutral"}>{late ? "متأخرة" : filingStatuses[item.status]}</Pill></td>
                <td>{item.dueAt ? formatDate(item.dueAt) : "—"}</td>
                <td>{item.filedAt ? `${formatDate(item.filedAt)} · وارد ${item.incomingNumber ?? "—"} · ${item.filedByName ?? ""}` : "—"}</td>
                <td>{item.receiptDocumentId ? <a className="link-btn" href={`/api/documents/file?id=${item.receiptDocumentId}`} target="_blank" rel="noreferrer">عرض</a> : "—"}</td>
              </tr>
            );
          })}</tbody>
        </table></div>
      )}
    </>
  );
}
