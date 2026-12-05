"use client";

import Link from "next/link";
import { useState } from "react";
import { serviceMethods, serviceResults, serviceStates } from "@/components/workflow-labels";
import { Empty, formatDate, Loader, PageHead, Pill, useData } from "@/components/ui";

type Party = { id: string; name: string; role: string; state: string; legalCase: { id: string; caseNumber: string; title: string }; attempts: { method: string; attemptedAt: string; result: string; proofDocumentId: string | null }[] };

export default function ServicePage() {
  const [state, setState] = useState("follow-up");
  const { data, error, reload } = useData<{ parties: Party[] }>("/api/service");
  const count = (key: string) => (data?.parties ?? []).filter((party) => party.state === key).length;
  const shown = (data?.parties ?? []).filter((party) => !state || party.state === state);
  return (
    <>
      <PageHead title="التبليغات" subtitle="لكل طرف: طريقة التبليغ والمحاولات والنتيجة والإثبات، ومن يحتاج متابعة. تُسجَّل المحاولات من صفحة القضية." />
      <div className="tabs">
        <button className={!state ? "active" : ""} onClick={() => setState("")}>الكل</button>
        {Object.entries(serviceStates).map(([key, [label]]) => <button key={key} className={state === key ? "active" : ""} onClick={() => setState(key)}>{label} ({count(key)})</button>)}
      </div>
      {!data ? <Loader error={error} retry={reload} /> : shown.length === 0 ? <Empty title="لا أطراف بهذه الحالة" /> : (
        <div className="table-wrap card"><table>
          <thead><tr><th>الطرف</th><th>القضية</th><th>المحاولات</th><th>آخر محاولة</th><th>الحالة</th></tr></thead>
          <tbody>{shown.map((party) => {
            const last = party.attempts.at(-1);
            const [label, tone] = serviceStates[party.state] ?? ["—", "neutral"];
            return (
              <tr key={party.id}>
                <td>{party.name}<small className="muted"> {party.role}</small></td>
                <td><Link href={`/app/cases/${party.legalCase.id}`}>{party.legalCase.caseNumber}</Link></td>
                <td>{party.attempts.length}</td>
                <td>{last ? <>{serviceMethods[last.method]} · {formatDate(last.attemptedAt)}: {serviceResults[last.result]}{last.proofDocumentId && <> · <a className="link-btn" href={`/api/documents/file?id=${last.proofDocumentId}`} target="_blank" rel="noreferrer">الإثبات</a></>}</> : "—"}</td>
                <td><Pill tone={tone}>{label}</Pill></td>
              </tr>
            );
          })}</tbody>
        </table></div>
      )}
    </>
  );
}
