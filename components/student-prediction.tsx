"use client";
import { useState } from "react";
import { Field, Loading } from "@/components/ui";
import { attendanceGrade } from "@/lib/attendance-grade";
import { useData } from "@/lib/db";
import { dateText } from "@/lib/format";
import { explain, type Level } from "@/lib/predict";
import type { build, ReportData } from "@/lib/report";
import type { RiskResult } from "@/lib/risk";

const PILL: Record<Level, [string, string]> = { low: ["present", "Low risk"], medium: ["late", "Medium risk"], high: ["absent", "High risk"] };
const Mark = ({ level }: { level?: Level }) => level ? <span className={`pill ${PILL[level][0]}`}>{PILL[level][1]}</span> : <span className="muted small">Not enough data</span>;

/** Written predictions for one student: one from academic grades, one from attendance. */
export function StudentPrediction({ course, data, rows, expected }: { course: string; data: ReportData; rows: ReturnType<typeof build>["rows"]; expected: Map<string, number> | null }) {
  const [student, setStudent] = useState(""), [source, setSource] = useState("");
  const x = rows.find((r) => r.student.id === student), plan = data.plans.find((p) => p.id === source);
  const mark = x && plan ? attendanceGrade(plan, x.obs as Parameters<typeof attendanceGrade>[1], data.adjustments.find((a) => a.plan_id === plan.id && a.student_id === student)?.attended) : null;
  // Sessions that were not held yet are left out, unless the lecturer typed the numbers.
  const attendance = !x ? null : mark ? { attended: mark.attended, total: mark.adjusted ? plan!.sessions : mark.held, score: mark.score, marks: mark.marks } : { attended: x.present + x.late, total: x.total };
  const absence = attendance && attendance.total >= 3 ? 1 - attendance.attended / attendance.total : null, grade = x?.grade ?? null;
  const { data: result, error } = useData(async () => {
    if (!student) return null;
    const r = await fetch("/api/insights/risk", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ students: [{ grade, absence: null }, { grade: null, absence }] }) });
    if (!r.ok) throw new Error("fetch " + r.status);
    return (await r.json() as { results: RiskResult[] }).results;
  }, [student, grade, absence]);
  const t = x && result ? explain({ name: x.student.full_name, grades: x.grades.map((g) => ({ title: g.title, score: Number(g.score), max: Number(g.max_score) })), attendance, expected: plan ? null : expected?.get(student), byGrade: result[0], byAttendance: result[1] }) : null;
  return <section className="panel stack"><div><h2>Prediction for one student</h2><p className="small muted">Two written predictions: one from grades and one from attendance.</p></div>
    <div className="form no-print"><Field label="Student"><select value={student} onChange={(e) => setStudent(e.target.value)}><option value="">Choose a student</option>{[...rows].sort((a, b) => a.student.full_name.localeCompare(b.student.full_name, "ar")).map((r) => <option key={r.student.id} value={r.student.id}>{r.student.full_name}</option>)}</select></Field>
      <Field label="Attendance data to use" hint={data.plans.length ? undefined : "Add a period in Grades to use attendance marks here."}><select value={source} onChange={(e) => setSource(e.target.value)}><option value="">Full attendance report</option>{data.plans.map((p) => <option key={p.id} value={p.id}>Attendance grade, {dateText(p.from_date)} to {dateText(p.to_date)}</option>)}</select></Field></div>
    {!x ? null : !t ? <Loading error={error} /> : <><p><b>{x.student.full_name}</b> ({x.student.code}), {course}</p>
      <div className="half"><div className="card"><div className="row between"><h3>Based on grades</h3><Mark level={t.grade.level} /></div><p>{t.grade.facts}</p>{t.grade.outcome && <p>{t.grade.outcome} {t.grade.risk}</p>}</div>
        <div className="card"><div className="row between"><h3>Based on attendance</h3><Mark level={t.attendance.level} /></div><p>{t.attendance.facts}</p>{t.attendance.outcome ? <p>{t.attendance.outcome} {t.attendance.risk} {t.attendance.expected}</p> : <p className="muted">This prediction needs at least 3 finished sessions.</p>}</div></div>
      <div className="note"><p><b>Summary.</b> {t.summary}</p>{t.advice && <p>{t.advice}</p>}</div></>}
  </section>;
}
