"use client";

import { use } from "react";
import { PrintSheet } from "@/components/PrintSheet";
import { formatDate, useData } from "@/components/ui";

type Report = { title: string; body: string; clientName: string; status: string; approvedByName: string | null; approvedAt: string | null };

export default function ReportPrint({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data, error } = useData<{ report: Report }>(`/api/client-reports?id=${id}`);
  const report = data?.report;
  return (
    <PrintSheet title={report?.title ?? "تقرير"} ready={Boolean(report)} error={error}>
      {report && (
        <>
          {report.status === "DRAFT" && <p className="no-print notice notice-error">مسودة لم تُعتمد بعد.</p>}
          <h1>{report.title}</h1>
          <p>إلى: {report.clientName}</p>
          <div className="print-page">{report.body}</div>
          {report.approvedByName && report.approvedAt && <p>اعتمده المحامي {report.approvedByName} بتاريخ {formatDate(report.approvedAt)}.</p>}
        </>
      )}
    </PrintSheet>
  );
}
