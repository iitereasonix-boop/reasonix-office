"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useUser } from "@/components/AppShell";
import { assignmentStatuses } from "@/components/workflow-labels";
import { Empty, formatDate, FormModal, Loader, money, PageHead, Pill, send, useData } from "@/components/ui";

type Assignment = { id: string; task: string; dueAt: string | null; expiresAt: string; status: string; openedAt: string | null; resultNote: string | null; resultAt: string | null; expenseAmount: string | null; expenseNote: string | null; expenseRecorded: boolean; correspondent: { name: string; governorate: string | null }; legalCase: { id: string; caseNumber: string } };
type Person = { id: string; name: string; phone: string; email: string | null; governorate: string | null };

export default function CorrespondentsPage() {
  const user = useUser();
  const office = user.role !== "TRAINEE_LAWYER";
  const { data, error, reload } = useData<{ correspondents: Person[]; assignments: Assignment[] }>("/api/correspondents");
  const [adding, setAdding] = useState(false);
  return (
    <>
      <PageHead title="المحامون المراسلون" subtitle="محامون خارج المحافظة يستلمون التكليف والمستندات عبر رابط محدود المدة، ويعيدون النتيجة ومصاريفهم من نفس الرابط. يُنشأ التكليف من صفحة القضية." action={office && <button className="btn btn-gold" onClick={() => setAdding(true)}><Plus size={16} /> محامٍ مراسل</button>} />
      {!data ? <Loader error={error} retry={reload} /> : (
        <>
          <section className="card">
            <header className="card-head"><h2>التكليفات</h2></header>
            {data.assignments.length === 0 ? <Empty title="لا تكليفات" /> : (
              <ul className="rows">{data.assignments.map((item) => (
                <li key={item.id}>
                  <span>{item.correspondent.name} · <Link href={`/app/cases/${item.legalCase.id}`}>{item.legalCase.caseNumber}</Link><small>{item.task.slice(0, 140)}{item.resultNote ? ` — النتيجة: ${item.resultNote.slice(0, 200)}` : ""}{item.expenseAmount ? ` — مصاريف ${money(item.expenseAmount)}${item.expenseRecorded ? " (سُجّلت)" : ""}` : ""}{item.status === "SENT" ? ` — ينتهي الرابط ${formatDate(item.expiresAt)}${item.openedAt ? " · فُتح" : " · لم يُفتح"}` : ""}</small></span>
                  <Pill tone={item.status === "DONE" ? "good" : item.status === "SENT" ? "info" : "neutral"}>{assignmentStatuses[item.status]}</Pill>
                  {office && item.status === "DONE" && item.expenseAmount && !item.expenseRecorded && <button className="btn btn-ghost btn-sm" onClick={async () => { await send(`/api/correspondents?id=${item.id}`, "PATCH", { action: "record-expense" }); await reload(); }}>سجّل المصاريف</button>}
                </li>
              ))}</ul>
            )}
          </section>
          <section className="card">
            <header className="card-head"><h2>دليل المراسلين ({data.correspondents.length})</h2></header>
            {data.correspondents.length === 0 ? <Empty title="لم يُضف أي محامٍ مراسل" /> : (
              <ul className="rows">{data.correspondents.map((person) => <li key={person.id}><span>{person.name}<small>{person.governorate ?? "—"} · <span dir="ltr">{person.phone}</span>{person.email ? ` · ${person.email}` : ""}</small></span></li>)}</ul>
            )}
          </section>
        </>
      )}
      {adding && (
        <FormModal
          title="محامٍ مراسل"
          fields={[
            { name: "name", label: "الاسم", required: true },
            { name: "phone", label: "الهاتف", type: "tel", required: true, dir: "ltr" },
            { name: "governorate", label: "المحافظة" },
            { name: "email", label: "البريد الإلكتروني", type: "email", dir: "ltr" },
            { name: "notes", label: "ملاحظات", type: "textarea", rows: 2 },
          ]}
          onClose={() => setAdding(false)}
          onSubmit={async (values) => { await send("/api/correspondents", "POST", values); await reload(); }}
        />
      )}
    </>
  );
}
