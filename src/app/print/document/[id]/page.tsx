"use client";

import { use } from "react";
import { PrintSheet } from "@/components/PrintSheet";
import { useData } from "@/components/ui";

type Doc = { title: string; pageCount: number; legalCase: { caseNumber: string }; pages: { page: number; text: string }[] };

/** A document's text, page by page, for saving as PDF. Redacted copies print with the hidden values already removed. */
export default function PrintDocument({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data, error } = useData<{ document: Doc }>(`/api/documents?id=${id}`);
  const doc = data?.document;
  return (
    <PrintSheet title={doc?.title ?? "مستند"} ready={Boolean(doc)} error={error}>
      {doc && (
        <>
          <h1>{doc.title}</h1>
          <p>القضية {doc.legalCase.caseNumber}</p>
          {doc.pages.map((page) => <section key={page.page} className="print-page"><div className="print-page-no">صفحة {page.page} من {doc.pageCount || doc.pages.length}</div><RedactedText text={page.text} /></section>)}
        </>
      )}
    </PrintSheet>
  );
}

/** Redacted values were replaced by █ characters in the stored text; they print as solid bars. */
function RedactedText({ text }: { text: string }) {
  return <>{text.split(/(█+)/).map((part, index) => (part.startsWith("█") ? <span key={index} className="print-redacted">{part}</span> : part))}</>;
}
