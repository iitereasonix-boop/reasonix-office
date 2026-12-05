"use client";

import { Check, PlaneTakeoff } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useUser } from "@/components/AppShell";
import { handoverReasons, todayInput } from "@/components/workflow-labels";
import { caseStatuses, Empty, formatDate, formatDateTime, Loader, PageHead, Pill, roleLabels, send, useData } from "@/components/ui";

type Staff = { id: string; name: string; role: string };
type Open = {
  cases: { id: string; caseNumber: string; title: string; status: string; assignedLawyerId: string; traineeLawyerId: string | null; client: { name: string }; hearings: { startsAt: string }[] }[];
  tasks: { id: string; title: string; dueAt: string | null; legalCase: { caseNumber: string } | null }[];
};
type Item = { id: string; kind: string; label: string; caseId: string | null; toUserId: string; toName?: string; acknowledgedAt: string | null; fromName?: string; handover?: { reason: string; createdAt: string } };
type History = { handovers: { id: string; fromName: string; reason: string; note: string | null; createdAt: string; createdByName: string; items: Item[] }[]; received: Item[] };

const kindLabel: Record<string, string> = { CASE_LEAD: "قضية (محامٍ مسؤول)", CASE_TRAINEE: "قضية (متدرب)", TASK: "مهمة" };

export default function HandoverPage() {
  const user = useUser();
  const senior = user.role === "SENIOR_LAWYER";
  const { data, error, reload } = useData<History>("/api/handover");
  const [fromId, setFromId] = useState("");
  return (
    <>
      <PageHead title={senior ? "تسليم الملفات" : "ما سُلّم إليّ"} subtitle={senior ? "عند إجازة موظف أو مغادرته: اعرض كل ملفاته ومهامه المفتوحة وحوّلها دفعة واحدة، مع سجل بمن استلم كل ملف." : "الملفات والمهام التي حُولت إليك من زميل."} />
      {senior && <NewHandover fromId={fromId} setFromId={setFromId} onDone={reload} />}
      {!data ? <Loader error={error} retry={reload} /> : (
        <>
          <section className="card">
            <header className="card-head"><h2>حُوّل إليك</h2></header>
            {data.received.length === 0 ? <Empty title="لم يُحوَّل إليك شيء" /> : (
              <ul className="rows">{data.received.map((item) => (
                <li key={item.id}>
                  <span>{item.caseId ? <Link href={`/app/cases/${item.caseId}`}>{item.label}</Link> : item.label}<small>{kindLabel[item.kind]} · من {item.fromName} · {item.handover ? `${handoverReasons[item.handover.reason]} ${formatDate(item.handover.createdAt)}` : ""}</small></span>
                  {item.acknowledgedAt ? <Pill tone="good">استلمت {formatDate(item.acknowledgedAt)}</Pill> : <button className="btn btn-gold btn-sm" onClick={async () => { await send(`/api/handover?id=${item.id}`, "PATCH"); await reload(); }}><Check size={14} /> تأكيد الاستلام</button>}
                </li>
              ))}</ul>
            )}
          </section>
          {senior && (
            <section className="card">
              <header className="card-head"><h2>سجل التسليمات</h2></header>
              {data.handovers.length === 0 ? <Empty title="لا توجد تسليمات سابقة" /> : data.handovers.map((handover) => (
                <details key={handover.id} className="handover-log">
                  <summary><b>{handover.fromName}</b> · {handoverReasons[handover.reason]} · {formatDateTime(handover.createdAt)} · {handover.items.length} بنداً · {handover.items.filter((item) => item.acknowledgedAt).length} مستلم</summary>
                  {handover.note && <p className="fact-note">{handover.note}</p>}
                  <ul className="rows">{handover.items.map((item) => <li key={item.id}><span>{item.label}<small>{kindLabel[item.kind]} ← {item.toName}</small></span><Pill tone={item.acknowledgedAt ? "good" : "warn"}>{item.acknowledgedAt ? `استلم ${formatDate(item.acknowledgedAt)}` : "لم يؤكد بعد"}</Pill></li>)}</ul>
                </details>
              ))}
            </section>
          )}
        </>
      )}
    </>
  );
}

function NewHandover({ fromId, setFromId, onDone }: { fromId: string; setFromId: (id: string) => void; onDone: () => Promise<unknown> }) {
  const { data: team } = useData<{ staff: Staff[] }>("/api/team");
  const { data: open, error, reload } = useData<Open>(fromId ? `/api/handover?userId=${fromId}` : null);
  const [targets, setTargets] = useState<Record<string, string>>({});
  const [all, setAll] = useState("");
  const [issue, setIssue] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState("");
  const staff = team?.staff ?? [];
  const lawyers = staff.filter((member) => member.id !== fromId && member.role !== "SECRETARY");
  const people = staff.filter((member) => member.id !== fromId);
  const rows = open ? [
    ...open.cases.map((item) => ({ key: `${item.assignedLawyerId === fromId ? "CASE_LEAD" : "CASE_TRAINEE"}:${item.id}`, label: `${item.caseNumber} — ${item.title}`, hint: `${item.client.name} · ${caseStatuses[item.status]}${item.hearings[0] ? ` · جلسة ${formatDateTime(item.hearings[0].startsAt)}` : ""}`, task: false })),
    ...open.tasks.map((item) => ({ key: `TASK:${item.id}`, label: item.title, hint: `${item.legalCase ? `القضية ${item.legalCase.caseNumber}` : "مهمة عامة"}${item.dueAt ? ` · تستحق ${formatDate(item.dueAt)}` : ""}`, task: true })),
  ] : [];
  const target = (key: string) => targets[key] ?? all;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const items = rows.filter((row) => target(row.key)).map((row) => { const [kind, entityId] = row.key.split(":"); return { kind, entityId, toUserId: target(row.key) }; });
    if (!items.length) { setIssue("اختر من يستلم ملفاً واحداً على الأقل."); return; }
    const day = (name: string) => { const value = String(form.get(name) ?? ""); return value ? new Date(`${value}T09:00:00+03:00`).toISOString() : undefined; };
    setBusy(true);
    setIssue("");
    try {
      await send("/api/handover", "POST", { fromUserId: fromId, reason: form.get("reason"), note: String(form.get("note") ?? "").trim() || undefined, startsOn: day("startsOn"), endsOn: day("endsOn"), deactivate: form.get("deactivate") === "on", items });
      setDone(`حُوّل ${items.length} بنداً، وأُبلغ المستلمون.`);
      setTargets({});
      setAll("");
      await reload();
      await onDone();
    } catch (problem) {
      setIssue(problem instanceof Error ? problem.message : "تعذر التسليم.");
    }
    setBusy(false);
  }

  return (
    <section className="card">
      <header className="card-head"><h2><PlaneTakeoff size={18} /> تسليم جديد</h2></header>
      <form className="form-grid" onSubmit={submit}>
        <label><span>الموظف *</span><select value={fromId} onChange={(event) => { setFromId(event.target.value); setTargets({}); setDone(""); }} required><option value="">اختر...</option>{staff.map((member) => <option key={member.id} value={member.id}>{member.name} — {roleLabels[member.role]}</option>)}</select></label>
        <label><span>السبب *</span><select name="reason" required defaultValue="LEAVE">{Object.entries(handoverReasons).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label><span>من تاريخ</span><input name="startsOn" type="date" defaultValue={todayInput()} /></label>
        <label><span>إلى تاريخ (للإجازة)</span><input name="endsOn" type="date" /></label>
        {fromId && (!open ? <div className="wide"><Loader error={error} retry={reload} /></div> : rows.length === 0 ? <div className="wide"><Empty title="لا ملفات أو مهام مفتوحة لهذا الموظف" /></div> : (
          <div className="wide">
            <label className="filters"><span>تحويل الكل إلى</span><select value={all} onChange={(event) => setAll(event.target.value)}><option value="">—</option>{lawyers.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}</select></label>
            <ul className="rows">{rows.map((row) => (
              <li key={row.key}>
                <span>{row.label}<small>{row.hint}</small></span>
                <select className="mini-select" aria-label="المستلم" value={target(row.key)} onChange={(event) => setTargets({ ...targets, [row.key]: event.target.value })}>
                  <option value="">يبقى كما هو</option>
                  {(row.task ? people : lawyers).map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}
                </select>
              </li>
            ))}</ul>
          </div>
        ))}
        <label className="wide"><span>ملاحظات التسليم</span><textarea name="note" rows={2} placeholder="أين الملفات الورقية، وما يحتاج متابعة عاجلة." /></label>
        <label className="check wide"><input type="checkbox" name="deactivate" /> إيقاف حساب الموظف (عند المغادرة النهائية)</label>
        {issue && <div className="notice notice-error wide">{issue}</div>}
        {done && <div className="notice notice-gold wide">{done}</div>}
        <div className="form-actions wide"><button className="btn btn-gold" disabled={busy || !fromId}>{busy ? "جارٍ التسليم..." : "تسليم المحدد"}</button></div>
      </form>
    </section>
  );
}
