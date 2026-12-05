"use client";

import { Check, MessageCircle, Upload, X } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useUser } from "@/components/AppShell";
import { courtChangeKinds, courtChangeStatuses, toLocalInput } from "@/components/workflow-labels";
import { caseStatuses, Empty, formatDateTime, Loader, Modal, PageHead, Pill, request, send, useData } from "@/components/ui";

type Change = {
  id: string; caseId: string | null; kind: string; caseReference: string | null; oldValue: string | null; newStartsAt: string | null; newStatus: string | null; excerpt: string;
  sourceDocumentId: string | null; status: string; createdAt: string; createdByName: string; appliedByName: string | null; appliedAt: string | null; messageId: string | null;
  legalCase: { id: string; caseNumber: string; title: string; client: { name: string } } | null;
};

export default function CourtChangesPage() {
  const user = useUser();
  const office = user.role !== "TRAINEE_LAWYER";
  const [status, setStatus] = useState("PENDING");
  const { data, error, reload } = useData<{ changes: Change[] }>(`/api/court-changes${status ? `?status=${status}` : ""}`);
  const { data: cases } = useData<{ cases: { id: string; caseNumber: string; title: string }[] }>(office ? "/api/cases" : null);
  const [uploading, setUploading] = useState(false);
  const [review, setReview] = useState<Change | null>(null);
  return (
    <>
      <PageHead
        title="تحديثات المحكمة"
        subtitle="لا توجد واجهة رسمية مفتوحة لمتابعة القضايا آلياً، لذلك: ارفع إشعار المحكمة أو الصق نصه، فيطابق النظام رقم القضية ويعرض الموعد القديم والجديد، وتعتمده بنقرة فيُحدَّث التقويم ويُجهَّز إشعار واتساب للموكل."
        action={office && <button className="btn btn-gold" onClick={() => setUploading(true)}><Upload size={16} /> رفع إشعار</button>}
      />
      <div className="tabs">{[["PENDING", "بانتظار الاعتماد"], ["APPLIED", "معتمدة"], ["DISMISSED", "مهملة"], ["", "الكل"]].map(([key, label]) => <button key={key} className={status === key ? "active" : ""} onClick={() => setStatus(key)}>{label}</button>)}</div>
      {!data ? <Loader error={error} retry={reload} /> : data.changes.length === 0 ? <Empty title="لا تغييرات هنا" /> : (
        <div className="table-wrap card"><table>
          <thead><tr><th>القضية</th><th>التغيير</th><th>القديم</th><th>الجديد</th><th>الحالة</th><th /></tr></thead>
          <tbody>{data.changes.map((item) => (
            <tr key={item.id}>
              <td>{item.legalCase ? <Link href={`/app/cases/${item.legalCase.id}`}>{item.legalCase.caseNumber}</Link> : <Pill tone="bad">لم تُطابق {item.caseReference ?? ""}</Pill>}<small className="muted"> {item.legalCase?.client.name}</small></td>
              <td>{courtChangeKinds[item.kind]}</td>
              <td>{item.oldValue ? formatDateTime(item.oldValue) : "—"}</td>
              <td><b>{item.newStartsAt ? formatDateTime(item.newStartsAt) : item.newStatus ?? "—"}</b></td>
              <td><Pill tone={item.status === "APPLIED" ? "good" : item.status === "PENDING" ? "warn" : "neutral"}>{courtChangeStatuses[item.status]}</Pill>{item.appliedByName && <small className="muted"> {item.appliedByName}</small>}</td>
              <td>{item.status === "PENDING" ? <button className="btn btn-ghost btn-sm" onClick={() => setReview(item)}>مراجعة</button> : item.messageId ? <Link className="link-btn" href="/app/whatsapp"><MessageCircle size={14} /> الرسالة</Link> : null}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      {uploading && <UploadNotice onClose={() => setUploading(false)} onDone={async (change) => { await reload(); setStatus("PENDING"); setReview(change); }} />}
      {review && <ReviewChange change={review} cases={cases?.cases ?? []} senior={user.role === "SENIOR_LAWYER"} office={office} onClose={() => setReview(null)} onDone={reload} />}
    </>
  );
}

function UploadNotice({ onClose, onDone }: { onClose: () => void; onDone: (change: Change) => Promise<unknown> }) {
  const [issue, setIssue] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (!(form.get("file") instanceof File) || !(form.get("file") as File).size) form.delete("file");
    setBusy(true);
    setIssue("");
    try {
      const body = await request<{ change: Change }>("/api/court-changes", { method: "POST", body: form });
      onClose();
      await onDone({ ...body.change, createdByName: "", appliedByName: null, legalCase: null });
    } catch (problem) {
      setIssue(problem instanceof Error ? problem.message : "تعذر قراءة الإشعار.");
      setBusy(false);
    }
  }
  return (
    <Modal title="إشعار من المحكمة" onClose={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <label className="wide"><span>ملف الإشعار (PDF أو صورة)</span><input name="file" type="file" /></label>
        <label className="wide"><span>أو الصق نص الإشعار</span><textarea name="text" rows={6} placeholder="القضية رقم 1234/2026 ... أُجّلت الجلسة إلى يوم ... الساعة ..." /></label>
        {issue && <div className="notice notice-error wide">{issue}</div>}
        <div className="form-actions wide"><button type="button" className="btn btn-ghost" onClick={onClose}>إلغاء</button><button className="btn btn-gold" disabled={busy}>{busy ? "جارٍ القراءة..." : "اقرأ الإشعار"}</button></div>
      </form>
    </Modal>
  );
}

function ReviewChange({ change, cases, senior, office, onClose, onDone }: { change: Change; cases: { id: string; caseNumber: string; title: string }[]; senior: boolean; office: boolean; onClose: () => void; onDone: () => Promise<unknown> }) {
  const [caseId, setCaseId] = useState(change.caseId ?? "");
  const [startsAt, setStartsAt] = useState(change.newStartsAt ? toLocalInput(change.newStartsAt) : "");
  const [status, setStatus] = useState("");
  const [notify, setNotify] = useState(true);
  const [issue, setIssue] = useState("");
  const [busy, setBusy] = useState(false);
  async function apply(dismiss: boolean) {
    setBusy(true);
    setIssue("");
    try {
      if (dismiss) await send(`/api/court-changes?id=${change.id}&dismiss=1`, "PATCH");
      else await send(`/api/court-changes?id=${change.id}`, "PATCH", { caseId: caseId || undefined, newStartsAt: startsAt ? new Date(`${startsAt}:00+03:00`).toISOString() : undefined, status: status || undefined, notifyClient: notify });
      await onDone();
      onClose();
    } catch (problem) {
      setIssue(problem instanceof Error ? problem.message : "تعذر الاعتماد.");
      setBusy(false);
    }
  }
  return (
    <Modal title="مراجعة إشعار المحكمة" onClose={onClose} wide>
      <div className="side-by-side">
        <div className="pane">
          <b>نص الإشعار</b>
          <div className="viewer-page">{change.excerpt}</div>
          {change.sourceDocumentId && <a className="link-btn" href={`/api/documents/file?id=${change.sourceDocumentId}`} target="_blank" rel="noreferrer">الملف الأصلي</a>}
        </div>
        <div className="pane form-grid">
          <label className="wide"><span>القضية{change.caseReference ? ` (الرقم في الإشعار: ${change.caseReference})` : ""}</span>
            <select value={caseId} onChange={(event) => setCaseId(event.target.value)}><option value="">اختر...</option>{cases.map((item) => <option key={item.id} value={item.id}>{item.caseNumber} — {item.title}</option>)}</select>
          </label>
          <div className="wide"><span className="muted">الموعد الحالي في النظام: </span><b>{change.oldValue ? formatDateTime(change.oldValue) : "لا جلسة قادمة"}</b></div>
          <label className="wide"><span>الموعد الجديد</span><input type="datetime-local" value={startsAt} onChange={(event) => setStartsAt(event.target.value)} /></label>
          {change.newStatus && <p className="form-note wide">ورد في الإشعار: {change.newStatus}</p>}
          {senior && <label className="wide"><span>تغيير حالة القضية (اختياري)</span><select value={status} onChange={(event) => setStatus(event.target.value)}><option value="">دون تغيير</option>{Object.entries(caseStatuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>}
          <label className="check wide"><input type="checkbox" checked={notify} onChange={(event) => setNotify(event.target.checked)} /> جهّز رسالة واتساب للموكل (تبقى مسودة حتى تعتمدها)</label>
        </div>
      </div>
      {issue && <div className="notice notice-error">{issue}</div>}
      {office && (
        <div className="form-actions">
          <button className="btn btn-ghost" disabled={busy} onClick={() => apply(true)}><X size={16} /> إهمال</button>
          <button className="btn btn-gold" disabled={busy || !caseId || (!startsAt && !status)} onClick={() => apply(false)}><Check size={16} /> اعتماد وتحديث التقويم</button>
        </div>
      )}
    </Modal>
  );
}
