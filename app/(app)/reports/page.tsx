"use client";
import { useEffect, useMemo, useState } from "react";
import { Bars, Empty, Field, Legend, Loading, Pill, SplitBars, Trend } from "@/components/ui";
import { useData } from "@/lib/db";
import { day, num, pct, shortDay } from "@/lib/format";
import { build, loadCourses, loadReport } from "@/lib/report";
import { exportSheet, type Row } from "@/lib/sheet";

export default function Reports() {
  const courses = useData(loadCourses, []);
  const [course, setCourse] = useState(""), [group, setGroup] = useState(""), [student, setStudent] = useState(""), [from, setFrom] = useState(""), [to, setTo] = useState("");
  useEffect(() => { if (!course && courses.data?.length) setCourse(courses.data[0].id); }, [courses.data, course]);
  const { data, error } = useData(async () => course ? loadReport(course) : null, [course]);
  const r = useMemo(() => data ? build(data, { group, from, to }) : null, [data, group, from, to]);
  if (!courses.data) return <Loading error={courses.error} />;
  const name = courses.data.find((c) => c.id === course)?.name ?? "", groups = [...new Set(data?.students.map((s) => s.group_name).filter(Boolean))] as string[];
  const one = r?.rows.find((x) => x.student.id === student), facts = one ?? r?.total, grade = one ? one.grade : r?.grade;
  const sess = new Map(data?.sessions.map((s) => [s.id, s]));
  const summary = (): Row[] => (one ? [one] : r!.rows).map((x) => ({ "Code": x.student.code, "Name": x.student.full_name, "Group": x.student.group_name, "Sessions": x.total, "Present": x.present, "Late": x.late, "Absent": x.absent, "Attendance rate %": x.rate == null ? null : Math.round(x.rate * 100), "Average delay in minutes": x.avgDelay == null ? null : +x.avgDelay.toFixed(1), "Grade %": x.grade == null ? null : +(x.grade * 100).toFixed(1) }));
  const detail = (): Row[] => (one ? [one] : r!.rows).flatMap((x) => [...x.obs].sort((a, b) => a.at - b.at).map((o) => { const s = sess.get((o as typeof o & { session: string }).session)!; return { "Code": x.student.code, "Name": x.student.full_name, "Date": s.session_date, "Session": s.title, "Status": { present: "Present", late: "Late", absent: "Absent" }[o.status], "Minutes late": o.delay }; }));
  const file = `Report: ${one?.student.full_name ?? name}`;
  const sorted = [...(r?.rows ?? [])].filter((x) => x.total);
  return <div className="stack wide"><div className="row between"><h1>{one ? `Report: ${one.student.full_name}` : `Report: ${name}`}</h1>{r && r.rows.length > 0 && <div className="row no-print"><button className="btn small" onClick={() => exportSheet(file, [{ name: "Summary", rows: summary() }, { name: "Attendance record", rows: detail() }], "xlsx")}>Excel</button><button className="btn small" onClick={() => exportSheet(file, [{ name: "Summary", rows: summary() }], "csv")}>CSV</button><button className="btn small" onClick={() => print()}>PDF</button></div>}</div>
    <div className="form no-print"><Field label="Subject"><select value={course} onChange={(e) => { setCourse(e.target.value); setStudent(""); setGroup(""); }}>{courses.data.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      <Field label="Group"><select value={group} onChange={(e) => { setGroup(e.target.value); setStudent(""); }}><option value="">All groups</option>{groups.map((g) => <option key={g}>{g}</option>)}</select></Field>
      <Field label="Student"><select value={student} onChange={(e) => setStudent(e.target.value)}><option value="">All students</option>{r?.rows.map((x) => <option key={x.student.id} value={x.student.id}>{x.student.full_name}</option>)}</select></Field>
      <Field label="From date"><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field><Field label="To date"><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field></div>
    {!courses.data.length ? <div className="panel"><Empty text="Add a subject first to see its reports here." /></div> : !r || !facts ? <Loading error={error} /> : !facts.total && grade == null ? <div className="panel"><Empty text="No finished sessions or grades in this period. A session enters the report after it ends." /></div> : <>
      <section className="panel facts"><div><b>{pct(facts.rate)}</b><span>Attendance</span></div><div><b>{pct(facts.lateRate)}</b><span>Late</span></div><div><b>{pct(facts.absentRate)}</b><span>Absent</span></div><div><b>{num(facts.avgDelay)}</b><span>Average delay in minutes</span></div><div><b>{pct(grade)}</b><span>{one ? "Student grade" : "Average grade"}</span></div></section>
      {one ? <div className="cols"><section className="panel stack"><h2>Attendance record</h2><div className="scroll"><table><tbody>{[...one.obs].sort((a, b) => b.at - a.at).map((o) => { const s = sess.get((o as typeof o & { session: string }).session)!; return <tr key={s.id}><td>{day(s.session_date)}<div className="small muted">{s.title}</div></td><td><Pill status={o.status} /></td><td className="n">{o.delay ? `${o.delay} min` : "—"}</td></tr>; })}</tbody></table></div></section>
        <section className="panel stack"><h2>Grades</h2>{one.grades.length ? <Bars max={1} rows={one.grades.map((g) => ({ label: g.title, value: g.score / g.max_score, text: `${Number(g.score)}/${Number(g.max_score)}` }))} /> : <Empty text="No grades for this student." />}</section></div> : <>
        {r.trend.length > 0 && <section className="panel stack"><div className="row between"><h2>Attendance per session</h2><Legend /></div><Trend rows={r.trend.slice(-30).map((t) => ({ label: shortDay(t.session.session_date), present: t.present, late: t.late, absent: t.absent }))} /></section>}
        {sorted.length > 0 && <div className="half"><section className="panel stack"><div className="row between"><h2>Attendance per student</h2><Legend /></div><SplitBars rows={[...sorted].sort((a, b) => a.rate! - b.rate!).slice(0, 25).map((x) => ({ label: x.student.full_name, present: x.present, late: x.late, absent: x.absent }))} /></section>
          <section className="panel stack"><h2>Average delay per student in minutes</h2><Bars rows={sorted.filter((x) => x.avgDelay != null).sort((a, b) => b.avgDelay! - a.avgDelay!).slice(0, 25).map((x) => ({ label: x.student.full_name, value: x.avgDelay!, text: num(x.avgDelay) }))} /></section></div>}
        <section className="panel stack"><h2>Students table</h2><div className="scroll"><table><thead><tr><th>Student</th><th>Sessions</th><th>Present</th><th>Late</th><th>Absent</th><th>Attendance</th><th>Grade</th></tr></thead><tbody>{r.rows.map((x) => <tr key={x.student.id}><td><button className="btn small no-print" onClick={() => { setStudent(x.student.id); scrollTo(0, 0); }}>{x.student.full_name}</button><span className="print-only">{x.student.full_name}</span></td><td className="n">{x.total}</td><td className="n">{x.present}</td><td className="n">{x.late}</td><td className="n">{x.absent}</td><td className="n">{pct(x.rate)}</td><td className="n">{pct(x.grade)}</td></tr>)}</tbody></table></div></section></>}
    </>}
  </div>;
}
