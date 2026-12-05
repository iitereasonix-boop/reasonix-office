"use client";

import { Download, Send } from "lucide-react";
import { use, useCallback, useEffect, useState, type FormEvent } from "react";
import { formatDate, formatDateTime, request, send } from "@/components/ui";

type Assignment = {
  office: string; correspondent: string; case: { caseNumber: string; title: string; court: string | null }; task: string; dueAt: string | null; expiresAt: string; status: string;
  resultNote: string | null; resultAt: string | null; expenseAmount: string | null; documents: { id: string; title: string; fileName: string; size: number }[];
};

/** The correspondent's page: no account, only the link. Shows the instruction and the shared papers, and takes the result back. */
export default function AssignmentPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [data, setData] = useState<Assignment | null>(null);
  const [error, setError] = useState("");
  const [issue, setIssue] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try { setData(await request<Assignment>(`/api/external/assignment?token=${encodeURIComponent(token)}`)); } catch (problem) { setError(problem instanceof Error ? problem.message : "تعذر فتح التكليف."); }
  }, [token]);
  useEffect(() => { void load(); }, [load]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const amount = String(form.get("expenseAmount") ?? "").trim();
    setBusy(true);
    setIssue("");
    try {
      await send("/api/external/assignment", "POST", { token, resultNote: String(form.get("resultNote") ?? "").trim(), expenseAmount: amount ? Number(amount) : undefined, expenseNote: String(form.get("expenseNote") ?? "").trim() || undefined });
      await load();
    } catch (problem) { setIssue(problem instanceof Error ? problem.message : "تعذر الإرسال."); }
    setBusy(false);
  }

  if (error) return <main className="login"><div className="login-card"><h1>التكليف غير متاح</h1><p className="muted">{error}</p></div></main>;
  if (!data) return <main className="login"><span className="spinner" /></main>;
  return (
    <main className="portal">
      <header className="portal-head"><b>{data.office}</b></header>
      <h1>تكليف للأستاذ/ة {data.correspondent}</h1>
      <section className="card card-pad">
        <p><b>القضية:</b> {data.case.caseNumber} — {data.case.title}{data.case.court ? ` · ${data.case.court}` : ""}</p>
        {data.dueAt && <p><b>الموعد المطلوب:</b> {formatDate(data.dueAt)}</p>}
        <div className="viewer-page">{data.task}</div>
        <p className="muted">ينتهي هذا الرابط في {formatDate(data.expiresAt)}.</p>
      </section>
      {data.documents.length > 0 && (
        <section className="card card-pad">
          <h2>المستندات</h2>
          <ul className="rows">{data.documents.map((doc) => <li key={doc.id}><span>{doc.title}<small>{doc.fileName}</small></span><a className="btn btn-ghost btn-sm" href={`/api/external/assignment?token=${encodeURIComponent(token)}&doc=${doc.id}`}><Download size={14} /> تنزيل</a></li>)}</ul>
        </section>
      )}
      <section className="card card-pad">
        <h2>النتيجة</h2>
        {data.status === "DONE" ? (
          <>
            <div className="viewer-page">{data.resultNote}</div>
            <p className="muted">أُرسلت {data.resultAt ? formatDateTime(data.resultAt) : ""}{data.expenseAmount ? ` · المصاريف ${data.expenseAmount} د.أ` : ""}. شكراً لك.</p>
          </>
        ) : (
          <form className="form-grid" onSubmit={submit}>
            <label className="wide"><span>ما تم في الإجراء والقرار والموعد القادم *</span><textarea name="resultNote" rows={6} required minLength={3} /></label>
            <label><span>المصاريف بالدينار</span><input name="expenseAmount" type="number" min={0} step="any" /></label>
            <label><span>بيان المصاريف</span><input name="expenseNote" placeholder="رسوم، تنقل، طوابع" /></label>
            {issue && <div className="notice notice-error wide">{issue}</div>}
            <div className="form-actions wide"><button className="btn btn-gold" disabled={busy}><Send size={16} /> {busy ? "جارٍ الإرسال..." : "إرسال النتيجة للمكتب"}</button></div>
            <p className="form-note wide">تُرسل النتيجة مرة واحدة ولا يمكن تعديلها بعد الإرسال.</p>
          </form>
        )}
      </section>
    </main>
  );
}
