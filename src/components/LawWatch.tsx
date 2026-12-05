"use client";

import { Bell, BellOff, FilePen } from "lucide-react";
import { useState } from "react";
import { Empty, formatDate, FormModal, Loader, Modal, Pill, send, useData } from "@/components/ui";
import { wordDiff, type ArticleChange } from "@/lib/workflows";

type Watch = { id: string; unseen: boolean; source: { id: string; title: string; reference: string; lastVerifiedAt: string | null; revisions: { id: string; detectedAt: string; publishedAt: string | null; effectiveAt: string | null; added: number; removed: number; changed: number }[] } };
type Revision = { id: string; origin: string; publishedAt: string | null; effectiveAt: string | null; reference: string | null; detectedAt: string; added: number; removed: number; changed: number; changes: ArticleChange[] };

export function useLawWatches() {
  return useData<{ watches: Watch[] }>("/api/library/watch");
}

export function WatchButton({ sourceId, watching, onChanged }: { sourceId: string; watching: boolean; onChanged: () => Promise<unknown> }) {
  return (
    <button className="icon-btn" aria-label={watching ? "إيقاف متابعة التعديلات" : "متابعة تعديلات هذا التشريع"} title={watching ? "إيقاف المتابعة" : "تابع التعديلات"}
      onClick={async () => { await send("/api/library/watch", "POST", { sourceId, watch: !watching }); await onChanged(); }}>
      {watching ? <BellOff size={16} /> : <Bell size={16} />}
    </button>
  );
}

export function WatchedLaws({ watches, onOpen }: { watches: Watch[]; onOpen: (sourceId: string, title: string) => void }) {
  if (!watches.length) return null;
  return (
    <section className="card">
      <header className="card-head"><h2><Bell size={18} /> تشريعات تتابعها</h2></header>
      <ul className="rows">{watches.map((watch) => {
        const last = watch.source.revisions[0];
        return (
          <li key={watch.id}>
            <button className="plain-btn" onClick={() => onOpen(watch.source.id, watch.source.title)}>{watch.source.title}<small>{last ? `آخر تعديل رُصد ${formatDate(last.detectedAt)}${last.publishedAt ? ` · نُشر ${last.publishedAt}` : ""}${last.effectiveAt ? ` · نافذ ${last.effectiveAt}` : ""} · ${last.changed} معدلة، ${last.added} مضافة، ${last.removed} ملغاة` : "لم يُرصد تعديل منذ بدء المتابعة"}</small></button>
            {watch.unseen && <Pill tone="warn">تعديل جديد</Pill>}
          </li>
        );
      })}</ul>
    </section>
  );
}

const kindLabel = { added: "مادة مضافة", removed: "مادة ملغاة", changed: "مادة معدلة" };

function Diff({ change }: { change: ArticleChange }) {
  if (change.kind !== "changed" || !change.before || !change.after) return <div className="viewer-page"><span className={change.kind === "added" ? "diff-add" : "diff-del"}>{change.after ?? change.before}</span></div>;
  const diff = wordDiff(change.before, change.after);
  return (
    <div className="side-by-side">
      <div className="pane"><b>النص السابق</b><div className="viewer-page">{diff.before.map((part, index) => <span key={index} className={part.changed ? "diff-del" : ""}>{part.text}</span>)}</div></div>
      <div className="pane"><b>النص الجديد</b><div className="viewer-page">{diff.after.map((part, index) => <span key={index} className={part.changed ? "diff-add" : ""}>{part.text}</span>)}</div></div>
    </div>
  );
}

export function RevisionsModal({ sourceId, title, senior, onClose, onChanged }: { sourceId: string; title: string; senior: boolean; onClose: () => void; onChanged: () => Promise<unknown> }) {
  const { data, error, reload } = useData<{ revisions: Revision[] }>(`/api/library/watch?sourceId=${sourceId}`);
  const [recording, setRecording] = useState(false);
  return (
    <Modal title={`تعديلات: ${title}`} onClose={onClose} wide>
      {senior && <div className="doc-tools"><button className="btn btn-ghost btn-sm" onClick={() => setRecording(true)}><FilePen size={15} /> تسجيل تعديل منشور</button></div>}
      {!data ? <Loader error={error} retry={reload} /> : data.revisions.length === 0 ? <Empty title="لا تعديلات مسجلة" hint="تُرصد التعديلات عند مزامنة التشريعات من المصدر الرسمي، أو عند تسجيلها يدوياً." /> : data.revisions.map((revision) => (
        <details key={revision.id} className="handover-log" open={revision === data.revisions[0]}>
          <summary><b>{formatDate(revision.detectedAt)}</b> · {revision.origin === "official" ? "من المصدر الرسمي" : "أُدخل يدوياً"}{revision.publishedAt ? ` · تاريخ النشر ${revision.publishedAt}` : ""}{revision.effectiveAt ? ` · تاريخ النفاذ ${revision.effectiveAt}` : ""}{revision.reference ? ` · ${revision.reference}` : ""} — {revision.changed} معدلة، {revision.added} مضافة، {revision.removed} ملغاة</summary>
          {revision.changes.map((change) => <div key={`${change.kind}-${change.number}`}><h3>المادة {change.number} <Pill tone={change.kind === "removed" ? "bad" : change.kind === "added" ? "good" : "warn"}>{kindLabel[change.kind]}</Pill></h3><Diff change={change} /></div>)}
        </details>
      ))}
      {recording && (
        <FormModal
          title="تسجيل نص معدّل"
          fields={[
            { name: "text", label: "النص الكامل الجديد للتشريع (من الجريدة الرسمية)", type: "textarea", required: true, rows: 10 },
            { name: "reference", label: "المرجع (العدد والصفحة)" },
            { name: "publishedAt", label: "تاريخ النشر", placeholder: "2026/11/30" },
            { name: "effectiveAt", label: "تاريخ النفاذ", placeholder: "بعد 30 يوماً من النشر" },
          ]}
          note="يُقارن النص بالنسخة الحالية مادةً مادة، ويُحفظ الفرق، ثم يحل النص الجديد محل القديم في المكتبة ويُنبَّه المتابعون."
          onClose={() => setRecording(false)}
          onSubmit={async (values) => { await send("/api/library/watch", "PUT", { ...values, sourceId }); await reload(); await onChanged(); }}
        />
      )}
    </Modal>
  );
}
