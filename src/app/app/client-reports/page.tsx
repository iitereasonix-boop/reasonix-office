"use client";

import { BadgeCheck, FilePlus2, Printer, RotateCcw, Send } from "lucide-react";
import { useState } from "react";
import { useUser } from "@/components/AppShell";
import { reportStatuses } from "@/components/workflow-labels";
import { Empty, formatDate, FormModal, Loader, Modal, PageHead, Pill, send, useData } from "@/components/ui";

type Report = { id: string; clientId: string; clientName: string; month: string; title: string; body: string; status: string; createdByName: string; approvedByName: string | null; approvedAt: string | null; sharedAt: string | null };

const lastMonth = () => { const now = new Date(); now.setDate(1); now.setMonth(now.getMonth() - 1); return now.toISOString().slice(0, 7); };

export default function ClientReportsPage() {
  const user = useUser();
  const senior = user.role === "SENIOR_LAWYER";
  const { data, error, reload } = useData<{ reports: Report[] }>("/api/client-reports");
  const { data: clients } = useData<{ clients: { id: string; name: string; type?: string }[] }>("/api/clients");
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<Report | null>(null);
  const [body, setBody] = useState("");
  const [issue, setIssue] = useState("");
  const act = async (payload: object) => {
    if (!open) return;
    setIssue("");
    try {
      const result = await send<{ report: Report }>(`/api/client-reports?id=${open.id}`, "PATCH", payload);
      await reload();
      setOpen({ ...open, ...result.report, clientName: open.clientName });
      setBody(result.report.body);
    } catch (problem) { setIssue(problem instanceof Error ? problem.message : "تعذر الحفظ."); }
  };
  return (
    <>
      <PageHead title="تقارير الشركات الشهرية" subtitle="تقرير شهري لكل موكل: ما تغيّر، الخطوات القادمة، والقرارات المطلوبة منه. يُولّد من سجلات الشهر، ويعتمده المحامي قبل المشاركة." action={<button className="btn btn-gold" onClick={() => setCreating(true)}><FilePlus2 size={16} /> تقرير جديد</button>} />
      {!data ? <Loader error={error} retry={reload} /> : data.reports.length === 0 ? <Empty title="لا توجد تقارير" /> : (
        <ul className="rows card">{data.reports.map((report) => (
          <li key={report.id}>
            <button className="plain-btn" onClick={() => { setOpen(report); setBody(report.body); setIssue(""); }}>{report.title}<small>{report.clientName} · {report.month}{report.approvedByName ? ` · اعتمده ${report.approvedByName}` : ""}</small></button>
            <Pill tone={report.status === "SHARED" ? "good" : report.status === "APPROVED" ? "info" : "warn"}>{reportStatuses[report.status]}</Pill>
          </li>
        ))}</ul>
      )}
      {creating && (
        <FormModal
          title="تقرير شهري لموكل"
          fields={[
            { name: "clientId", label: "الموكل", type: "select", required: true, options: (clients?.clients ?? []).map((client) => [client.id, client.name]) },
            { name: "month", label: "الشهر (YYYY-MM)", required: true, defaultValue: lastMonth(), dir: "ltr" },
          ]}
          note="يُجمع من تحديثات القضايا والجلسات والأحكام والمهام وطلبات الموافقة في ذلك الشهر. عدّله قبل الاعتماد."
          submitLabel="توليد المسودة"
          onClose={() => setCreating(false)}
          onSubmit={async (values) => { const result = await send<{ report: Report }>("/api/client-reports", "POST", values); await reload(); setOpen({ ...result.report, clientName: clients?.clients.find((client) => client.id === values.clientId)?.name ?? "" }); setBody(result.report.body); }}
        />
      )}
      {open && (
        <Modal title={open.title} onClose={() => setOpen(null)} wide>
          <p className="form-note">{open.clientName} · {reportStatuses[open.status]}{open.approvedAt ? ` · اعتُمد ${formatDate(open.approvedAt)}` : ""}{open.sharedAt ? ` · شورك ${formatDate(open.sharedAt)}` : ""}</p>
          <textarea className="report-body" rows={18} value={body} readOnly={open.status !== "DRAFT"} onChange={(event) => setBody(event.target.value)} />
          {issue && <div className="notice notice-error">{issue}</div>}
          <div className="form-actions">
            {open.status === "DRAFT" && <button className="btn btn-ghost" disabled={body === open.body} onClick={() => act({ body })}>حفظ التعديل</button>}
            {open.status === "DRAFT" && senior && <button className="btn btn-gold" onClick={() => act(body === open.body ? { action: "approve" } : { body, action: "approve" })}><BadgeCheck size={16} /> اعتماد</button>}
            {open.status === "APPROVED" && <button className="btn btn-gold" onClick={() => act({ action: "share" })}><Send size={16} /> مشاركة مع الموكل</button>}
            {open.status !== "DRAFT" && senior && <button className="btn btn-ghost" onClick={() => act({ action: "reopen" })}><RotateCcw size={16} /> إعادة للتحرير</button>}
            <a className="btn btn-ghost" href={`/print/report/${open.id}`} target="_blank" rel="noreferrer"><Printer size={16} /> طباعة / PDF</a>
          </div>
          {open.status === "SHARED" && <p className="form-note">يظهر التقرير للموكل في بوابة العملاء، وأُعدّت رسالة واتساب بانتظار الاعتماد في صفحة الرسائل.</p>}
        </Modal>
      )}
    </>
  );
}
