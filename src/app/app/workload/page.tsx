"use client";

import { Empty, formatDate, Loader, PageHead, Pill, roleLabels, useData } from "@/components/ui";

type Person = { id: string; name: string; role: string; openCases: number; hearings: number; deadlines: number; filings: number; tasks: number; minutes: number; percent: number; level: string; busyDays: { day: string; count: number }[] };

export default function WorkloadPage() {
  const { data, error, reload } = useData<{ from: string; to: string; people: Person[] }>("/api/workload");
  return (
    <>
      <PageHead title="ضغط العمل للأسبوعين القادمين" subtitle="جلسات كل محامٍ ومواعيده ومذكراته ومهامه بتقدير وقتها، من الأخف حملاً إلى الأثقل، لتوزيع الملف الجديد على من يتسع وقته." />
      {!data ? <Loader error={error} retry={reload} /> : data.people.length === 0 ? <Empty title="لا يوجد محامون" /> : (
        <>
          <p className="form-note">من {formatDate(data.from)} إلى {formatDate(data.to)}. التقدير: الجلسة ساعتان، المذكرة ساعة ونصف، الموعد النهائي ساعتان، والمهمة بتقديرها أو ساعة، من 60 ساعة عمل فعلي في الأسبوعين.</p>
          <div className="table-wrap card"><table>
            <thead><tr><th>المحامي</th><th>القضايا المفتوحة</th><th>جلسات</th><th>مواعيد طعن</th><th>مذكرات جاهزة</th><th>مهام</th><th>الوقت المقدر</th><th>الحمل</th></tr></thead>
            <tbody>{data.people.map((person) => (
              <tr key={person.id}>
                <td><b>{person.name}</b><small className="muted"> {roleLabels[person.role]}</small>{person.busyDays.length > 0 && <small className="muted"><br />أيام مزدحمة: {person.busyDays.map((day) => `${day.day.slice(5).replace("-", "/")} (${day.count})`).join("، ")}</small>}</td>
                <td>{person.openCases}</td><td>{person.hearings}</td><td>{person.deadlines}</td><td>{person.filings}</td><td>{person.tasks}</td>
                <td>{Math.round(person.minutes / 60)} ساعة</td>
                <td style={{ minWidth: 140 }}>
                  <div className={`load-bar ${person.percent >= 90 ? "over" : ""}`}><span style={{ width: `${Math.min(person.percent, 100)}%` }} /></div>
                  <Pill tone={person.level === "high" ? "bad" : person.level === "medium" ? "warn" : "good"}>{person.percent}%</Pill>
                </td>
              </tr>
            ))}</tbody>
          </table></div>
        </>
      )}
    </>
  );
}
