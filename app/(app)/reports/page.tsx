"use client";
import { useEffect, useMemo, useState } from "react";
import { Bars, Columns, Empty, Field, Legend, Loading, Pill, Trend } from "@/components/ui";
import { summarize } from "@/lib/analysis";
import { buckets } from "@/lib/attendance-grade";
import { useData, type Session } from "@/lib/db";
import { dateText, day, monthText, num, pct, shortDay } from "@/lib/format";
import { build, loadCourses, loadReport } from "@/lib/report";
import { exportSheet, type Row } from "@/lib/sheet";

type Built = ReturnType<typeof build>;
type Row1 = Built["rows"][number];
type Split = ReturnType<typeof buckets>;

const parts = (x: Row1, b: Split) => b.keys.map((k) => ({ label: b.monthly ? monthText(k) : shortDay(k), value: summarize(x.obs.filter((o) => b.key((o as typeof o & { date: string }).date) === k)).rate }));
const Facts = ({ f, grade, label }: { f: Pick<Row1, "rate" | "lateRate" | "absentRate" | "avgDelay">; grade: number | null; label: string }) => <section className="panel facts"><div><b>{pct(f.rate)}</b><span>Attendance</span></div><div><b>{pct(f.lateRate)}</b><span>Late</span></div><div><b>{pct(f.absentRate)}</b><span>Absent</span></div><div><b>{num(f.avgDelay)}</b><span>Average delay in minutes</span></div><div><b>{pct(grade)}</b><span>{label}</span></div></section>;

function StudentReport({ x, split, sess }: { x: Row1; split: Split; sess: Map<string, Session> }) {
  return <><Facts f={x} grade={x.grade} label="Student grade" />
    {x.total > 0 && <section className="panel stack"><h2>Attendance percentage by {split.monthly ? "month" : "week"}</h2><Columns title={`Attendance percentage of ${x.student.full_name}`} rows={[...parts(x, split), { label: "Period", value: x.rate }]} /><p className="small muted">{split.monthly ? "Each column is one month." : "Each column is one week, labelled with its first day."} The last column is the whole period: {x.present + x.late} of {x.total} sessions attended.</p></section>}
    <div className="cols"><section className="panel stack"><h2>Attendance record</h2><div className="scroll"><table><tbody>{[...x.obs].sort((a, b) => b.at - a.at).map((o) => { const s = sess.get((o as typeof o & { session: string }).session)!; return <tr key={s.id}><td>{day(s.session_date)}<div className="small muted">{s.title}</div></td><td><Pill status={o.status} /></td><td className="n">{o.delay ? `${o.delay} min` : "—"}</td></tr>; })}</tbody></table></div></section>
      <section className="panel stack"><h2>Grades</h2>{x.grades.length ? <Bars max={1} rows={x.grades.map((g) => ({ label: g.title, value: g.score / g.max_score, text: `${Number(g.score)}/${Number(g.max_score)}` }))} /> : <Empty text="No grades for this student." />}</section></div></>;
}

export default function Reports() {
  const courses = useData(loadCourses, []);
  const [course, setCourse] = useState(""), [group, setGroup] = useState(""), [student, setStudent] = useState(""), [from, setFrom] = useState(""), [to, setTo] = useState("");
  useEffect(() => { if (!course && courses.data?.length) setCourse(courses.data[0].id); }, [courses.data, course]);
  const { data, error } = useData(async () => course ? loadReport(course) : null, [course]);
  const r = useMemo(() => data ? build(data, { group, from, to }) : null, [data, group, from, to]);
  const split = useMemo(() => buckets((r?.trend ?? []).map((t) => t.session.session_date)), [r]);
  const [each, setEach] = useState(false);
  useEffect(() => { if (!each) return; const done = () => setEach(false); addEventListener("afterprint", done); const t = setTimeout(() => print(), 100); return () => { clearTimeout(t); removeEventListener("afterprint", done); }; }, [each]);
  if (!courses.data) return <Loading error={courses.error} />;
  const name = courses.data.find((c) => c.id === course)?.name ?? "", groups = [...new Set(data?.students.map((s) => s.group_name).filter(Boolean))] as string[];
  const one = r?.rows.find((x) => x.student.id === student), facts = one ?? r?.total, grade = one ? one.grade : r?.grade;
  const sess = new Map<string, Session>(data?.sessions.map((s) => [s.id, s]));
  const summary = (): Row[] => (one ? [one] : r!.rows).map((x) => ({ "Code": x.student.code, "Name": x.student.full_name, "Group": x.student.group_name, "Sessions": x.total, "Present": x.present, "Late": x.late, "Absent": x.absent, "Attendance rate %": x.rate == null ? null : Math.round(x.rate * 100), "Average delay in minutes": x.avgDelay == null ? null : +x.avgDelay.toFixed(1), "Grade %": x.grade == null ? null : +(x.grade * 100).toFixed(1) }));
  const detail = (): Row[] => (one ? [one] : r!.rows).flatMap((x) => [...x.obs].sort((a, b) => a.at - b.at).map((o) => { const s = sess.get((o as typeof o & { session: string }).session)!; return { "Code": x.student.code, "Name": x.student.full_name, "Date": s.session_date, "Session": s.title, "Status": { present: "Present", late: "Late", absent: "Absent" }[o.status], "Minutes late": o.delay }; }));
  const file = `Report: ${one?.student.full_name ?? name}`;
  const sorted = [...(r?.rows ?? [])].filter((x) => x.total);
  const first = r?.trend[0]?.session.session_date, last = r?.trend.at(-1)?.session.session_date;
  const period = from || to ? `${from ? dateText(from) : "Start"} to ${to ? dateText(to) : "today"}` : first && last ? `${dateText(first)} to ${dateText(last)}` : "";
  return <><div className={`stack wide ${each ? "no-print" : ""}`}><div className="row between"><h1>{one ? `Report: ${one.student.full_name}` : `Report: ${name}`}</h1>{r && r.rows.length > 0 && <div className="row no-print"><button className="btn small" onClick={() => exportSheet(file, [{ name: "Summary", rows: summary() }, { name: "Attendance record", rows: detail() }], "xlsx")}>Excel</button><button className="btn small" onClick={() => exportSheet(file, [{ name: "Summary", rows: summary() }], "csv")}>CSV</button><button className="btn small" onClick={() => print()}>PDF</button>{!one && sorted.length > 0 && <button className="btn small" onClick={() => setEach(true)}>PDF per student</button>}</div>}</div>
    {period && <p className="muted">{one ? `${name}, ` : ""}{period}</p>}
    <div className="form no-print"><Field label="Subject"><select value={course} onChange={(e) => { setCourse(e.target.value); setStudent(""); setGroup(""); }}>{courses.data.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      <Field label="Group"><select value={group} onChange={(e) => { setGroup(e.target.value); setStudent(""); }}><option value="">All groups</option>{groups.map((g) => <option key={g}>{g}</option>)}</select></Field>
      <Field label="Student"><select value={student} onChange={(e) => setStudent(e.target.value)}><option value="">All students</option>{r?.rows.map((x) => <option key={x.student.id} value={x.student.id}>{x.student.full_name}</option>)}</select></Field>
      <Field label="From date"><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field><Field label="To date"><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field></div>
    {!courses.data.length ? <div className="panel"><Empty text="Add a subject first to see its reports here." /></div> : !r || !facts ? <Loading error={error} /> : !facts.total && grade == null ? <div className="panel"><Empty text="No finished sessions or grades in this period. A session enters the report after it ends." /></div> : <>
      {one ? <><button className="link no-print" onClick={() => setStudent("")}>Back to all students</button><StudentReport x={one} split={split} sess={sess} /></> : <><Facts f={facts} grade={grade ?? null} label="Average grade" />
        {sorted.length > 0 && <section className="panel stack"><h2>All students: attendance percentage</h2><div className="upright-wrap"><div style={{ minWidth: sorted.length * 34 }}><Columns upright title="Attendance percentage of all students" average={r.total.rate} rows={[...sorted].sort((a, b) => a.rate! - b.rate!).map((x) => ({ label: x.student.full_name, value: x.rate }))} /></div></div><p className="small muted">One column per student. The dashed line is the average, {pct(r.total.rate)}.</p></section>}
        {sorted.length > 0 && <section className="panel stack"><div><h2>A chart for each student</h2><p className="small muted">Attendance percentage by {split.monthly ? "month" : "week"}, then for the whole period. Press a name for the full report.</p></div><div className="cards">{sorted.map((x) => <div className="card" key={x.student.id}><div className="row between"><button className="link" onClick={() => { setStudent(x.student.id); scrollTo(0, 0); }}>{x.student.full_name}</button><strong>{pct(x.rate)}</strong></div><Columns title={`Attendance percentage of ${x.student.full_name}`} rows={[...parts(x, split), { label: "Period", value: x.rate }]} /></div>)}</div></section>}
        {r.trend.length > 0 && <section className="panel stack"><div className="row between"><h2>Attendance per session</h2><Legend /></div><Trend rows={r.trend.slice(-30).map((t) => ({ label: shortDay(t.session.session_date), present: t.present, late: t.late, absent: t.absent }))} /></section>}
        {sorted.some((x) => x.avgDelay) && <section className="panel stack"><h2>Average delay per student in minutes</h2><Bars rows={sorted.filter((x) => x.avgDelay != null).sort((a, b) => b.avgDelay! - a.avgDelay!).slice(0, 25).map((x) => ({ label: x.student.full_name, value: x.avgDelay!, text: num(x.avgDelay) }))} /></section>}
        <section className="panel stack"><h2>Students table</h2><div className="scroll"><table><thead><tr><th>Student</th><th>Sessions</th><th>Present</th><th>Late</th><th>Absent</th><th>Attendance</th><th>Grade</th></tr></thead><tbody>{r.rows.map((x) => <tr key={x.student.id}><td><button className="btn small no-print" onClick={() => { setStudent(x.student.id); scrollTo(0, 0); }}>{x.student.full_name}</button><span className="print-only">{x.student.full_name}</span></td><td className="n">{x.total}</td><td className="n">{x.present}</td><td className="n">{x.late}</td><td className="n">{x.absent}</td><td className="n">{pct(x.rate)}</td><td className="n">{pct(x.grade)}</td></tr>)}</tbody></table></div></section></>}
    </>}
  </div>{each && r && <div className="each">{sorted.map((x) => <article className="page stack" key={x.student.id}><h1>Report: {x.student.full_name}</h1><p>{x.student.code}, {name}, {period}</p><StudentReport x={x} split={split} sess={sess} /></article>)}</div>}</>;
}
