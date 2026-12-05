"use client";

import { Plus, RefreshCw, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useUser } from "@/components/AppShell";
import { expiringKinds } from "@/components/workflow-labels";
import { Empty, formatDate, FormModal, Loader, PageHead, Pill, send, useData } from "@/components/ui";

type Item = { id: string; caseId: string | null; caseNumber: string | null; kind: string; title: string; holderName: string; expiresAt: string; remindDays: number; responsibleName: string; daysLeft: number; state: string; notes: string | null };

export default function ExpiriesPage() {
  const user = useUser();
  const { data, error, reload } = useData<{ items: Item[] }>("/api/expiries");
  const { data: team } = useData<{ staff: { id: string; name: string }[] }>("/api/team");
  const { data: cases } = useData<{ cases: { id: string; caseNumber: string; title: string }[] }>("/api/cases");
  const [adding, setAdding] = useState(false);
  const [renewing, setRenewing] = useState<Item | null>(null);
  const canDelete = user.role !== "TRAINEE_LAWYER";
  const groups: [string, string, string][] = [["expired", "منتهية", "bad"], ["renew", "تقترب من الانتهاء", "warn"], ["valid", "سارية", "good"]];
  return (
    <>
      <PageHead title="تقويم انتهاء الوثائق" subtitle="الوكالات والتفويضات والهويات والسجلات التجارية: تذكير قبل الانتهاء بالمدة التي تحددها، للموظف المسؤول." action={<button className="btn btn-gold" onClick={() => setAdding(true)}><Plus size={16} /> وثيقة</button>} />
      {!data ? <Loader error={error} retry={reload} /> : data.items.length === 0 ? <Empty title="لا توجد وثائق متابعة" /> : groups.map(([state, label, tone]) => {
        const items = data.items.filter((item) => item.state === state);
        if (!items.length) return null;
        return (
          <section key={state} className="card">
            <header className="card-head"><h2>{label} ({items.length})</h2></header>
            <ul className="rows">{items.map((item) => (
              <li key={item.id}>
                <span>{expiringKinds[item.kind]}: {item.title}<small>{item.holderName} · المسؤول {item.responsibleName}{item.caseNumber && item.caseId ? <> · <Link href={`/app/cases/${item.caseId}`}>{item.caseNumber}</Link></> : ""}</small></span>
                <Pill tone={tone}>{formatDate(item.expiresAt)} · {item.daysLeft < 0 ? `منذ ${-item.daysLeft} يوماً` : `بعد ${item.daysLeft} يوماً`}</Pill>
                <span className="row-actions">
                  <button className="btn btn-ghost btn-sm" onClick={() => setRenewing(item)}><RefreshCw size={14} /> جُدّدت</button>
                  {canDelete && <button className="icon-btn" aria-label="حذف" onClick={async () => { await send(`/api/expiries?id=${item.id}`, "DELETE"); await reload(); }}><Trash2 size={15} /></button>}
                </span>
              </li>
            ))}</ul>
          </section>
        );
      })}
      {adding && (
        <FormModal
          title="وثيقة لها تاريخ انتهاء"
          fields={[
            { name: "kind", label: "النوع", type: "select", required: true, defaultValue: "POWER_OF_ATTORNEY", options: Object.entries(expiringKinds) },
            { name: "title", label: "الوصف", required: true, placeholder: "وكالة خاصة رقم ..." },
            { name: "holderName", label: "صاحب الوثيقة", required: true },
            { name: "expiresAt", label: "تاريخ الانتهاء", type: "date", required: true },
            { name: "remindDays", label: "التذكير قبل (أيام)", type: "number", defaultValue: "30" },
            { name: "responsibleId", label: "المسؤول عن التجديد", type: "select", required: true, defaultValue: user.id, options: (team?.staff ?? []).map((member) => [member.id, member.name]) },
            { name: "caseId", label: "القضية (اختياري)", type: "select", options: (cases?.cases ?? []).map((item) => [item.id, `${item.caseNumber} — ${item.title}`]) },
            { name: "notes", label: "ملاحظات", type: "textarea", rows: 2 },
          ]}
          onClose={() => setAdding(false)}
          onSubmit={async (values) => { await send("/api/expiries", "POST", values); await reload(); }}
        />
      )}
      {renewing && (
        <FormModal
          title={`تجديد: ${renewing.title}`}
          fields={[{ name: "expiresAt", label: "تاريخ الانتهاء الجديد", type: "date", required: true }, { name: "notes", label: "ملاحظات", type: "textarea", rows: 2 }]}
          onClose={() => setRenewing(null)}
          onSubmit={async (values) => { await send(`/api/expiries?id=${renewing.id}`, "PATCH", values); await reload(); }}
        />
      )}
    </>
  );
}
