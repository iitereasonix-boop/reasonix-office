"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { PrintSheet } from "@/components/PrintSheet";
import { request } from "@/components/ui";

type Doc = { id: string; title: string; pageCount: number; legalCase: { caseNumber: string; title: string }; pages: { page: number; text: string }[] };

/** The pleading followed by its exhibits in order, with an index, as one document to save as PDF. */
function Bundle() {
  const ids = (useSearchParams().get("ids") ?? "").split(",").filter(Boolean).slice(0, 40);
  const key = ids.join(",");
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    Promise.all(key.split(",").filter(Boolean).map((id) => request<{ document: Doc }>(`/api/documents?id=${id}`).then((body) => body.document)))
      .then((list) => { if (live) setDocs(list); })
      .catch((issue) => { if (live) setError(issue instanceof Error ? issue.message : "تعذر تحميل المستندات."); });
    return () => { live = false; };
  }, [key]);
  let start = 2;
  const index = (docs ?? []).map((doc, at) => { const from = start; start += Math.max(doc.pages.length, 1); return { doc, at, from }; });
  return (
    <PrintSheet title={docs?.[0] ? `حزمة ${docs[0].legalCase.caseNumber}` : "حزمة"} ready={Boolean(docs)} error={error}>
      {docs && docs.length > 0 && (
        <>
          <section className="print-page">
            <h1>حزمة التقديم — القضية {docs[0].legalCase.caseNumber}</h1>
            <table>
              <thead><tr><th>#</th><th>المستند</th><th>الصفحات</th><th>من صفحة</th></tr></thead>
              <tbody>{index.map(({ doc, at, from }) => <tr key={doc.id}><td>{at === 0 ? "اللائحة" : `مبرز ${at}`}</td><td>{doc.title}</td><td>{doc.pages.length}</td><td>{from}</td></tr>)}</tbody>
            </table>
            <p className="no-print form-note">الحزمة مبنية من النص المقروء لكل مستند للمراجعة قبل التقديم. للتقديم الرسمي ارفع الملفات الأصلية نفسها.</p>
          </section>
          {index.map(({ doc, at }) => doc.pages.map((page) => (
            <section key={`${doc.id}-${page.page}`} className="print-page">
              <div className="print-page-no">{at === 0 ? "اللائحة" : `مبرز ${at}`}: {doc.title} — صفحة {page.page} من {doc.pages.length}</div>
              {page.text}
            </section>
          )))}
        </>
      )}
    </PrintSheet>
  );
}

export default function BundlePage() {
  return <Suspense><Bundle /></Suspense>;
}
