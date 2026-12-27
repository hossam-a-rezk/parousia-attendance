"use client";
import { useMemo, useState } from "react";
import { Confirm, Empty, Field, Loading, Modal, useAction } from "@/components/ui";
import { attendanceGrade, type Plan } from "@/lib/attendance-grade";
import { db, must, useData } from "@/lib/db";
import { dateText, num, pct, today } from "@/lib/format";
import { build, loadReport, type ReportData } from "@/lib/report";
import { exportSheet, type Row } from "@/lib/sheet";

const label = (p: Plan) => `${dateText(p.from_date)} to ${dateText(p.to_date)}`;

function PlanForm({ course, data, plan, close }: { course: string; data: ReportData; plan?: Plan; close: (id?: string) => void }) {
  const { busy, run } = useAction();
  const dates = useMemo(() => data.sessions.filter((s) => s.finalized).map((s) => s.session_date).sort(), [data]);
  const [from, setFrom] = useState(plan?.from_date ?? dates[0] ?? today()), [to, setTo] = useState(plan?.to_date ?? dates.at(-1) ?? today());
  const [typed, setTyped] = useState(plan ? String(plan.sessions) : ""), [marks, setMarks] = useState(String(plan ? Number(plan.marks) : 30));
  const held = dates.filter((d) => d >= from && d <= to).length, count = typed || String(held || ""), n = Number(count), m = Number(marks);
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); const row = { course_id: course, from_date: from, to_date: to, sessions: n, marks: m }; let id = "";
    if (await run(async () => { id = (await must(plan ? db.from("attendance_plans").update(row).eq("id", plan.id).select("id").single() : db.from("attendance_plans").insert(row).select("id").single()) as { id: string }).id; }, "Period saved")) close(id);
  };
  return <Modal title={plan ? "Edit period" : "New period"} onClose={() => close()}><form className="form" onSubmit={save}>
    <Field label="From date"><input type="date" required value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
    <Field label="To date"><input type="date" required min={from} value={to} onChange={(e) => setTo(e.target.value)} /></Field>
    <Field label="Number of sessions"><input type="number" required min={1} max={300} step={1} value={count} onChange={(e) => setTyped(e.target.value)} /></Field>
    <Field label="Total attendance marks"><input type="number" required min={0.5} max={99999} step={0.5} value={marks} onChange={(e) => setMarks(e.target.value)} /></Field>
    <p className="note all">{n > 0 && m > 0 ? <><b>{num(m, 2)} ÷ {n} = {num(m / n, 2)} marks per session.</b> </> : null}{held} finished {held === 1 ? "session is" : "sessions are"} recorded in this period.{n > 0 && n < held ? ` Only the first ${n} will count.` : n > held ? " Sessions not held yet count as missed until they are recorded." : ""}</p>
    <button className="btn primary all" disabled={busy}>Save period</button>
  </form></Modal>;
}

export function AttendanceGrades({ course, name }: { course: string; name: string }) {
  const { data, error, reload } = useData(() => loadReport(course), [course]);
  const { busy, run } = useAction();
  const [chosen, setChosen] = useState(""), [student, setStudent] = useState(""), [form, setForm] = useState<{ plan?: Plan }>(), [del, setDel] = useState(false);
  const rows = useMemo(() => data ? build(data).rows : [], [data]);
  if (!data) return <section className="panel no-print"><Loading error={error} /></section>;
  const plan = data.plans.find((p) => p.id === chosen) ?? data.plans[0];
  const list = plan ? rows.map((x) => ({ student: x.student, ...attendanceGrade(plan, x.obs as Parameters<typeof attendanceGrade>[1], data.adjustments.find((a) => a.plan_id === plan.id && a.student_id === x.student.id)?.attended) })) : [];
  const one = list.find((x) => x.student.id === student);
  const adjust = (attended: number) => run(async () => { const { error } = await db.from("attendance_adjustments").upsert({ plan_id: plan.id, student_id: student, attended }, { onConflict: "plan_id,student_id" }); if (error) throw error; await reload(); }, "Attendance adjusted");
  const reset = () => run(async () => { await must(db.from("attendance_adjustments").delete().eq("plan_id", plan.id).eq("student_id", student).select("plan_id").single()); await reload(); }, "Recorded attendance restored");
  const edit = (input: HTMLInputElement, old: number, missed: boolean) => { const v = input.valueAsNumber; if (v === old) return; if (!input.checkValidity() || Number.isNaN(v)) { input.reportValidity(); return; } adjust(missed ? plan.sessions - v : v); };
  const table = (): Row[] => list.map((x) => ({ "Code": x.student.code, "Name": x.student.full_name, "Sessions attended": x.attended, "Sessions missed": x.missed, "Marks obtained": +x.score.toFixed(2), "Total marks": x.marks, "Attendance grade %": +(x.ratio * 100).toFixed(1), "Adjusted by lecturer": x.adjusted ? "Yes" : "No" }));
  return <>
    <section className="panel stack no-print"><div className="row between"><div><h2>Attendance grades</h2><p className="small muted">Calculated from the attendance in Reports. Kept separate from the academic total above.</p></div><button className="btn primary" onClick={() => setForm({})}>New period</button></div>
      {!plan ? <Empty text="Choose a period, how many sessions count and how many marks attendance is worth. For example, 5 sessions for 30 marks gives 6 marks per session." /> : !list.length ? <Empty text="This subject has no students. Add them from Subjects and sessions." /> : <>
        <div className="form"><Field label="Period"><select value={plan.id} onChange={(e) => setChosen(e.target.value)}>{data.plans.map((p) => <option key={p.id} value={p.id}>{label(p)}</option>)}</select></Field>
          <Field label="Student"><select value={student} onChange={(e) => setStudent(e.target.value)}><option value="">Choose a student</option>{list.map((x) => <option key={x.student.id} value={x.student.id}>{x.student.full_name}</option>)}</select></Field></div>
        <div className="row between"><p><b>{num(Number(plan.marks), 2)} ÷ {plan.sessions} = {num(Number(plan.marks) / plan.sessions, 2)} marks per session</b></p><div className="row"><button className="btn small" onClick={() => setForm({ plan })}>Edit period</button><button className="btn small danger" onClick={() => setDel(true)}>Delete period</button></div></div>
        {one && <div className="stack tight"><h3>Review {one.student.full_name}</h3><div className="form">
          <Field label="Sessions attended"><input key={`a${one.student.id}${plan.id}${one.attended}`} type="number" min={0} max={plan.sessions} step={1} disabled={busy} defaultValue={one.attended} onBlur={(e) => edit(e.currentTarget, one.attended, false)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} /></Field>
          <Field label="Sessions missed"><input key={`m${one.student.id}${plan.id}${one.missed}`} type="number" min={0} max={plan.sessions} step={1} disabled={busy} defaultValue={one.missed} onBlur={(e) => edit(e.currentTarget, one.missed, true)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} /></Field></div>
          <div className="row"><span className="small muted">Recorded by the system: {one.recorded} attended of {one.held} held. Your change affects this grade only, not the attendance record.</span>{one.adjusted && <button className="btn small" disabled={busy} onClick={reset}>Use recorded attendance</button>}</div></div>}</>}
    </section>
    {one && <section className="panel stack written"><div className="row between"><h2>Attendance grade report</h2><button className="btn small no-print" onClick={() => print()}>PDF</button></div>
      <p><b>{one.student.full_name}</b> ({one.student.code}), {name}, {label(plan)}.</p>
      <p>The student attended {one.attended} of {plan.sessions} sessions and missed {one.missed}. Each session is worth {num(one.perSession, 2)} marks.</p>
      <p><b>The student obtained {num(one.score, 2)} out of {num(one.marks, 2)} attendance marks ({pct(one.ratio)}).</b></p>
      {one.adjusted && <p className="small muted">The number of sessions was adjusted by the lecturer.</p>}</section>}
    {plan && list.length > 0 && <section className="panel stack no-print"><div className="row between"><h2>Attendance grades of all students</h2><div className="row"><button className="btn small" onClick={() => exportSheet(`Attendance grades ${name}`, [{ name: "Attendance grades", rows: table() }], "xlsx")}>Export Excel</button><button className="btn small" onClick={() => exportSheet(`Attendance grades ${name}`, [{ name: "Attendance grades", rows: table() }], "csv")}>Export CSV</button></div></div>
      <div className="scroll"><table><thead><tr><th>Student</th><th>Attended</th><th>Missed</th><th>Marks</th><th>Percentage</th></tr></thead><tbody>{list.map((x) => <tr key={x.student.id}><td><button className="link" onClick={() => setStudent(x.student.id)}>{x.student.full_name}</button>{x.adjusted && <div className="small muted">Adjusted</div>}</td><td className="n">{x.attended}</td><td className="n">{x.missed}</td><td className="n">{num(x.score, 2)} / {num(x.marks, 2)}</td><td className="n">{pct(x.ratio)}</td></tr>)}</tbody></table></div></section>}
    {form && <PlanForm course={course} data={data} plan={form.plan} close={(id) => { setForm(undefined); if (id) { setChosen(id); reload(); } }} />}
    {del && plan && <Confirm title="Delete period" text={`The attendance grades and adjustments for ${label(plan)} will be permanently deleted. The attendance record is kept.`} action="Delete period" onClose={() => setDel(false)} onYes={async () => { await must(db.from("attendance_plans").delete().eq("id", plan.id).select("id").single()); setChosen(""); await reload(); }} />}
  </>;
}
