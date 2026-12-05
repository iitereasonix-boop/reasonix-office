"use client";

import { use } from "react";
import { PrintSheet } from "@/components/PrintSheet";
import { originalActions, originalKinds } from "@/components/workflow-labels";
import { formatDate, formatDateTime, useData } from "@/components/ui";

type Original = {
  id: string; kind: string; title: string; deliveredBy: string; receivedAt: string; location: string; status: string; holder: string | null; notes: string | null; receivedByName: string;
  movements: { id: string; action: string; person: string | null; location: string | null; note: string | null; at: string; recordedByName: string }[];
  legalCase: { caseNumber: string; title: string; client: { name: string } };
};

/** Receipt for an original: when it is returned to the client it is the handover receipt they sign. */
export default function OriginalReceipt({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data, error } = useData<{ original: Original }>(`/api/originals?id=${id}`);
  const item = data?.original;
  const returned = item?.movements.findLast((move) => move.action === "RETURNED_TO_CLIENT");
  return (
    <PrintSheet title={returned ? "سند تسليم أصل" : "سند استلام أصل"} ready={Boolean(item)} error={error}>
      {item && (
        <>
          <h1>{returned ? "سند تسليم مستند أصلي إلى الموكل" : "سند استلام مستند أصلي من الموكل"}</h1>
          <table><tbody>
            <tr><th>الموكل</th><td>{item.legalCase.client.name}</td></tr>
            <tr><th>القضية</th><td>{item.legalCase.caseNumber} — {item.legalCase.title}</td></tr>
            <tr><th>المستند</th><td>{originalKinds[item.kind]}: {item.title}</td></tr>
            <tr><th>سلّمه للمكتب</th><td>{item.deliveredBy} بتاريخ {formatDate(item.receivedAt)} · استلمه {item.receivedByName}</td></tr>
            {returned && <tr><th>سُلّم إلى</th><td>{returned.person ?? item.holder} بتاريخ {formatDate(returned.at)}</td></tr>}
            {item.notes && <tr><th>ملاحظات</th><td>{item.notes}</td></tr>}
          </tbody></table>
          <h3>حركة المستند</h3>
          <table>
            <thead><tr><th>التاريخ</th><th>الحركة</th><th>الشخص</th><th>المكان</th><th>سجّلها</th></tr></thead>
            <tbody>{item.movements.map((move) => <tr key={move.id}><td>{formatDateTime(move.at)}</td><td>{originalActions[move.action]}</td><td>{move.person ?? "—"}</td><td>{move.location ?? "—"}</td><td>{move.recordedByName}</td></tr>)}</tbody>
          </table>
          <div className="print-sign"><div>{returned ? "توقيع المستلم (الموكل)" : "توقيع المسلِّم (الموكل)"}</div><div>توقيع المكتب وختمه</div></div>
        </>
      )}
    </PrintSheet>
  );
}
