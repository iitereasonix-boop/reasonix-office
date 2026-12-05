"use client";

import { Printer } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { originalKinds, originalStatuses } from "@/components/workflow-labels";
import { Empty, formatDate, Loader, PageHead, Pill, useData } from "@/components/ui";

type Original = { id: string; kind: string; title: string; deliveredBy: string; receivedAt: string; location: string; status: string; holder: string | null; legalCase: { id: string; caseNumber: string; client: { name: string } } };

export default function OriginalsPage() {
  const [status, setStatus] = useState("");
  const { data, error, reload } = useData<{ originals: Original[] }>(`/api/originals${status ? `?status=${status}` : ""}`);
  return (
    <>
      <PageHead title="عهدة المستندات الأصلية" subtitle="كل أصل لدى المكتب: من سلّمه، أين يُحفظ، ومن أخذه ومتى عاد. تُسجَّل الأصول والحركات من صفحة القضية." />
      <div className="tabs">{[["", "الكل"], ...Object.entries(originalStatuses)].map(([key, label]) => <button key={key} className={status === key ? "active" : ""} onClick={() => setStatus(key)}>{label}</button>)}</div>
      {!data ? <Loader error={error} retry={reload} /> : data.originals.length === 0 ? <Empty title="لا توجد أصول" /> : (
        <div className="table-wrap card"><table>
          <thead><tr><th>الأصل</th><th>القضية</th><th>سلّمه</th><th>الحالة</th><th>المكان أو الحائز</th><th /></tr></thead>
          <tbody>{data.originals.map((item) => (
            <tr key={item.id}>
              <td>{originalKinds[item.kind]}: {item.title}</td>
              <td><Link href={`/app/cases/${item.legalCase.id}`}>{item.legalCase.caseNumber}</Link><small className="muted"> {item.legalCase.client.name}</small></td>
              <td>{item.deliveredBy}<small className="muted"> {formatDate(item.receivedAt)}</small></td>
              <td><Pill tone={item.status === "IN_OFFICE" ? "good" : item.status === "CHECKED_OUT" ? "warn" : "neutral"}>{originalStatuses[item.status]}</Pill></td>
              <td>{item.status === "IN_OFFICE" ? item.location : item.holder}</td>
              <td><a className="icon-btn" aria-label="طباعة سند" href={`/print/original/${item.id}`} target="_blank" rel="noreferrer"><Printer size={15} /></a></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </>
  );
}
