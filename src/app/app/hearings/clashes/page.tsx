"use client";

import { ArrowLeftRight, Check, UserPlus, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useUser } from "@/components/AppShell";
import { coverageStatuses } from "@/components/workflow-labels";
import { Empty, formatDateTime, FormModal, Loader, PageHead, Pill, send, useData } from "@/components/ui";

type Attendance = { hearingId: string; caseId: string; caseNumber: string; startsAt: string; attendeeId: string; placeLabel: string };
type Clash = { attendeeId: string; first: Attendance; second: Attendance; minutesApart: number };
type Coverage = {
  id: string; hearingId: string; status: string; note: string | null; createdAt: string; respondedAt: string | null; mine: boolean;
  fromName: string; toName: string; requestedByName: string; fromUserId: string;
  details: { caseNumber?: string; startsAt?: string; place?: string; purpose?: string | null };
};

export default function ClashesPage() {
  const user = useUser();
  const { data, error, reload } = useData<{ clashes: Clash[]; requests: Coverage[] }>("/api/hearings/coverage?days=45");
  const { data: team } = useData<{ staff: { id: string; name: string; role: string; active?: boolean }[] }>("/api/team");
  const [asking, setAsking] = useState<Attendance | null>(null);
  const name = (id: string) => team?.staff.find((member) => member.id === id)?.name ?? "—";
  const colleagues = (team?.staff ?? []).filter((member) => member.role !== "SECRETARY" && member.active !== false);
  const covered = new Set((data?.requests ?? []).filter((item) => item.status === "PENDING" || item.status === "ACCEPTED").map((item) => item.hearingId));
  const incoming = (data?.requests ?? []).filter((item) => item.mine && item.status === "PENDING");

  const hearingRow = (item: Attendance) => (
    <span>
      <Link href={`/app/cases/${item.caseId}`}>{item.caseNumber}</Link> · {formatDateTime(item.startsAt)}<small>{item.placeLabel}</small>
      {covered.has(item.hearingId) ? <Pill tone="info">طُلب زميل</Pill> : (user.role !== "TRAINEE_LAWYER" || item.attendeeId === user.id) && (
        <button className="btn btn-ghost btn-sm" onClick={() => setAsking(item)}><UserPlus size={14} /> اطلب زميلاً</button>
      )}
    </span>
  );

  return (
    <>
      <PageHead title="تعارض الجلسات والزملاء البدلاء" subtitle="جلستان لنفس المحامي في وقتين متقاربين وبمحكمتين مختلفتين، خلال 45 يوماً." />
      {!data ? <Loader error={error} retry={reload} /> : (
        <>
          {incoming.length > 0 && (
            <section className="card">
              <header className="card-head"><h2>طلبات حضور موجهة إليك</h2></header>
              <ul className="rows">{incoming.map((item) => (
                <li key={item.id}>
                  <span>القضية {item.details.caseNumber} · {item.details.startsAt ? formatDateTime(item.details.startsAt) : ""}<small>{item.details.place}{item.details.purpose ? ` · ${item.details.purpose}` : ""} · من {item.fromName}{item.note ? ` — «${item.note}»` : ""}</small></span>
                  <span className="row-actions">
                    <button className="btn btn-gold btn-sm" onClick={async () => { await send(`/api/hearings/coverage?id=${item.id}`, "PATCH", { accept: true }); await reload(); }}><Check size={14} /> أحضرها</button>
                    <button className="btn btn-ghost btn-sm" onClick={async () => { await send(`/api/hearings/coverage?id=${item.id}`, "PATCH", { accept: false }); await reload(); }}><X size={14} /> أعتذر</button>
                  </span>
                </li>
              ))}</ul>
            </section>
          )}
          <section className="card">
            <header className="card-head"><h2><ArrowLeftRight size={18} /> التعارضات</h2></header>
            {data.clashes.length === 0 ? <Empty title="لا تعارض في الجلسات القادمة" /> : (
              <ul className="rows">{data.clashes.map((clash) => (
                <li key={`${clash.first.hearingId}-${clash.second.hearingId}`} className="estate-asset">
                  <span><b>{name(clash.attendeeId)}</b><small>بين الجلستين {clash.minutesApart} دقيقة فقط</small></span>
                  <div className="closing-list">{hearingRow(clash.first)}{hearingRow(clash.second)}</div>
                </li>
              ))}</ul>
            )}
          </section>
          <section className="card">
            <header className="card-head"><h2>طلبات الزملاء</h2></header>
            {data.requests.length === 0 ? <Empty title="لا توجد طلبات" /> : (
              <ul className="rows">{data.requests.map((item) => (
                <li key={item.id}>
                  <span>القضية {item.details.caseNumber} · {item.details.startsAt ? formatDateTime(item.details.startsAt) : ""}<small>من {item.fromName} إلى {item.toName} · طلبها {item.requestedByName}</small></span>
                  <Pill tone={item.status === "ACCEPTED" ? "good" : item.status === "DECLINED" ? "bad" : "warn"}>{coverageStatuses[item.status]}</Pill>
                  {item.status === "PENDING" && !item.mine && <button className="btn btn-ghost btn-sm" onClick={async () => { await send(`/api/hearings/coverage?id=${item.id}`, "DELETE"); await reload(); }}>إلغاء</button>}
                </li>
              ))}</ul>
            )}
          </section>
        </>
      )}
      {asking && (
        <FormModal
          title={`زميل بديل لجلسة ${asking.caseNumber}`}
          fields={[
            { name: "toUserId", label: "الزميل", type: "select", required: true, options: colleagues.filter((member) => member.id !== asking.attendeeId).map((member) => [member.id, member.name]) },
            { name: "note", label: "ملاحظة للزميل", type: "textarea", rows: 3, placeholder: "المطلوب في الجلسة، ومكان الملف." },
          ]}
          note="يصل الطلب للزميل في التنبيهات، ولا يُعتبر بديلاً حتى يؤكد الحضور."
          submitLabel="إرسال الطلب"
          onClose={() => setAsking(null)}
          onSubmit={async (values) => { await send("/api/hearings/coverage", "POST", { ...values, hearingId: asking.hearingId }); await reload(); }}
        />
      )}
    </>
  );
}
