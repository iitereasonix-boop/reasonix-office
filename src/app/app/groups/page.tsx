"use client";

import { FolderKanban, Plus, Send } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useUser } from "@/components/AppShell";
import { caseStatuses, Empty, formatDate, formatDateTime, FormModal, Loader, Modal, PageHead, Pill, send, updateKinds, useData } from "@/components/ui";
import { statusTone } from "@/components/case-status";

type Group = { id: string; name: string; clientId: string; clientName: string; description: string | null; createdAt: string; _count: { cases: number } };
type Detail = {
  group: { id: string; name: string; clientId: string; description: string | null; cases: { id: string; caseNumber: string; title: string; status: string; updatedAt: string; hearings: { startsAt: string }[]; updates: { occurredAt: string; note: string }[] }[] };
  candidates: { id: string; caseNumber: string; title: string }[];
};

export default function GroupsPage() {
  const user = useUser();
  const senior = user.role === "SENIOR_LAWYER";
  const { data, error, reload } = useData<{ groups: Group[] }>("/api/groups");
  const { data: clients } = useData<{ clients: { id: string; name: string }[] }>(senior ? "/api/clients" : null);
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  return (
    <>
      <PageHead title="الملفات الجماعية" subtitle="مطالبات كثيرة متشابهة لموكل واحد: تحديث وتذكير ومراسلة دفعة واحدة، مع سجل مستقل لكل ملف." action={senior && <button className="btn btn-gold" onClick={() => setCreating(true)}><Plus size={16} /> مجموعة</button>} />
      {!data ? <Loader error={error} retry={reload} /> : data.groups.length === 0 ? <Empty title="لا توجد مجموعات" /> : (
        <ul className="rows card">{data.groups.map((group) => (
          <li key={group.id}><button className="plain-btn" onClick={() => setOpenId(group.id)}><FolderKanban size={15} /> {group.name}<small>{group.clientName} · {group._count.cases} ملف · {formatDate(group.createdAt)}</small></button></li>
        ))}</ul>
      )}
      {creating && (
        <FormModal
          title="مجموعة ملفات"
          fields={[
            { name: "name", label: "الاسم", required: true, placeholder: "مطالبات شيكات — شركة ..." },
            { name: "clientId", label: "الموكل", type: "select", required: true, options: (clients?.clients ?? []).map((client) => [client.id, client.name]) },
            { name: "description", label: "الوصف", type: "textarea", rows: 2 },
          ]}
          note="بعد الإنشاء أضف قضايا الموكل إلى المجموعة من نافذتها."
          onClose={() => setCreating(false)}
          onSubmit={async (values) => { const result = await send<{ group: { id: string } }>("/api/groups", "POST", values); await reload(); setOpenId(result.group.id); }}
        />
      )}
      {openId && <GroupModal id={openId} senior={senior} trainee={user.role === "TRAINEE_LAWYER"} onClose={() => setOpenId(null)} onChanged={reload} />}
    </>
  );
}

function GroupModal({ id, senior, trainee, onClose, onChanged }: { id: string; senior: boolean; trainee: boolean; onClose: () => void; onChanged: () => Promise<unknown> }) {
  const { data, error, reload } = useData<Detail>(`/api/groups?id=${id}`);
  const [chosen, setChosen] = useState<string[]>([]);
  const [action, setAction] = useState<"" | "update" | "message" | "task">("");
  const [issue, setIssue] = useState("");
  const [done, setDone] = useState("");
  const members = async (body: object) => { await send(`/api/groups?id=${id}`, "PATCH", body); setChosen([]); await reload(); await onChanged(); };
  const all = data?.group.cases.map((item) => item.id) ?? [];

  async function bulk(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "").trim();
    const body: Record<string, unknown> = { caseIds: chosen };
    if (action === "update") body.update = { kind: text("kind"), note: text("note"), status: text("status") || undefined };
    if (action === "message") body.message = { body: text("body") };
    if (action === "task") body.task = { title: text("title"), dueAt: text("dueAt") ? new Date(`${text("dueAt")}T09:00:00+03:00`).toISOString() : undefined };
    setIssue("");
    try {
      const result = await send<{ cases: number; messages: number }>("/api/groups?action=bulk", "POST", body);
      setDone(`طُبّق على ${result.cases} ملفاً${action === "message" ? `، وأُعدّت ${result.messages} رسالة بانتظار الاعتماد` : ""}. سُجّل الإجراء في سجل كل ملف.`);
      setAction("");
      await reload();
    } catch (problem) { setIssue(problem instanceof Error ? problem.message : "تعذر التنفيذ."); }
  }

  return (
    <Modal title={data?.group.name ?? "المجموعة"} onClose={onClose} wide>
      {!data ? <Loader error={error} retry={reload} /> : (
        <>
          {data.group.description && <p className="form-note">{data.group.description}</p>}
          {done && <div className="notice notice-gold">{done}</div>}
          <div className="doc-tools">
            <label className="check"><input type="checkbox" checked={chosen.length === all.length && all.length > 0} onChange={(event) => setChosen(event.target.checked ? all : [])} /> تحديد الكل ({chosen.length}/{all.length})</label>
            {!trainee && <button className="btn btn-ghost btn-sm" disabled={!chosen.length} onClick={() => setAction("update")}>تحديث جماعي</button>}
            {!trainee && <button className="btn btn-ghost btn-sm" disabled={!chosen.length} onClick={() => setAction("message")}><Send size={14} /> مراسلة</button>}
            {!trainee && <button className="btn btn-ghost btn-sm" disabled={!chosen.length} onClick={() => setAction("task")}>مهمة لكل ملف</button>}
            {senior && <button className="btn btn-ghost btn-sm" disabled={!chosen.length} onClick={() => members({ remove: chosen })}>إخراج من المجموعة</button>}
          </div>
          {action && (
            <form className="form-grid card" onSubmit={bulk}>
              {action === "update" && <>
                <label><span>نوع التحديث</span><select name="kind" defaultValue="OTHER">{Object.entries(updateKinds).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
                {senior && <label><span>حالة القضايا (اختياري)</span><select name="status" defaultValue=""><option value="">دون تغيير</option>{Object.entries(caseStatuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>}
                <label className="wide"><span>ما جرى *</span><textarea name="note" rows={3} required /></label>
              </>}
              {action === "message" && <label className="wide"><span>نص الرسالة * (يمكن استخدام {"{{client_name}}"} و {"{{case_number}}"})</span><textarea name="body" rows={4} required /></label>}
              {action === "task" && <>
                <label><span>عنوان المهمة *</span><input name="title" required /></label>
                <label><span>تاريخ الاستحقاق</span><input name="dueAt" type="date" /></label>
              </>}
              {issue && <div className="notice notice-error wide">{issue}</div>}
              <div className="form-actions wide"><button type="button" className="btn btn-ghost" onClick={() => setAction("")}>إلغاء</button><button className="btn btn-gold">تطبيق على {chosen.length} ملف</button></div>
            </form>
          )}
          {data.group.cases.length === 0 ? <Empty title="لا ملفات في المجموعة" /> : (
            <ul className="rows">{data.group.cases.map((item) => (
              <li key={item.id}>
                <label className="check"><input type="checkbox" checked={chosen.includes(item.id)} onChange={(event) => setChosen(event.target.checked ? [...chosen, item.id] : chosen.filter((value) => value !== item.id))} /></label>
                <span><Link href={`/app/cases/${item.id}`}>{item.caseNumber}</Link> — {item.title}<small>{item.hearings[0] ? `الجلسة ${formatDateTime(item.hearings[0].startsAt)}` : "لا جلسة قادمة"}{item.updates[0] ? ` · آخر تحديث ${formatDate(item.updates[0].occurredAt)}: ${item.updates[0].note.slice(0, 80)}` : ""}</small></span>
                <Pill tone={statusTone(item.status)}>{caseStatuses[item.status]}</Pill>
              </li>
            ))}</ul>
          )}
          {senior && data.candidates.length > 0 && (
            <details className="handover-log"><summary>إضافة قضايا الموكل الأخرى ({data.candidates.length})</summary>
              <ul className="rows">{data.candidates.map((item) => <li key={item.id}><span>{item.caseNumber} — {item.title}</span><button className="btn btn-ghost btn-sm" onClick={() => members({ add: [item.id] })}>إضافة</button></li>)}</ul>
              <button className="btn btn-ghost btn-sm" onClick={() => members({ add: data.candidates.map((item) => item.id) })}>إضافة الكل</button>
            </details>
          )}
        </>
      )}
    </Modal>
  );
}
