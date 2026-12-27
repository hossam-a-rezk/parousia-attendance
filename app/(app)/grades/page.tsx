"use client";
import { useEffect, useState } from "react";
import { AttendanceGrades } from "@/components/attendance-grades";
import { Confirm, Empty, Field, Loading, Modal, useAction } from "@/components/ui";
import { all, db, must, useData, type Grade, type Student } from "@/lib/db";
import { num } from "@/lib/format";
import { loadCourses } from "@/lib/report";
import { exportSheet, parseGrades, readSheet, type Row } from "@/lib/sheet";

function Import({ course, students, close }: { course: string; students: Student[]; close: (saved?: boolean) => void }) {
  const { busy, run } = useAction();
  const [res, setRes] = useState<{ rows: { course_id: string; student_id: string; title: string; score: number; max_score: number }[]; bad: string[]; titles: string[] }>();
  const [problem, setProblem] = useState("");
  const read = async (file?: File) => {
    setRes(undefined); setProblem(""); if (!file) return;
    try {
      const { headers, rows } = await readSheet(file), { grades, bad } = parseGrades(headers, rows), by = new Map(students.map((s) => [s.code, s.id]));
      const unknown = [...new Set(grades.filter((g) => !by.has(g.code)).map((g) => g.code))];
      const ok = new Map(grades.filter((g) => by.has(g.code)).map((g) => [g.code + "\0" + g.title, { course_id: course, student_id: by.get(g.code)!, title: g.title, score: g.score, max_score: g.max }]));
      setRes({ rows: [...ok.values()], bad: [...unknown.map((c) => `Code ${c} is not in this subject`), ...bad], titles: [...new Set(grades.map((g) => g.title))] });
    } catch (e) { setProblem(String(e).includes("NO_CODE_COLUMN") ? "There is no Code column in the first row. Download the subject template and fill in the grades there." : "The file could not be read. Use Excel or CSV, smaller than 5 MB."); }
  };
  return <Modal title="Upload grades from a file" onClose={() => close()}>
    <div className="row between"><p className="small">A Code column, then one column per assessment. Put the maximum in brackets, for example: Midterm (30).</p><button className="btn small" onClick={() => exportSheet("Grades template", [{ name: "Grades", rows: students.map((s) => ({ "Code": s.code, "Name": s.full_name, "Midterm (30)": null })) }], "xlsx")}>Download subject template</button></div>
    <Field label="Excel or CSV file"><input type="file" accept=".xlsx,.xls,.csv" onChange={(e) => read(e.target.files?.[0])} /></Field>
    {problem && <p className="note bad">{problem}</p>}
    {res && <><p className="note">{res.rows.length} grades ready to save in: {res.titles.join(", ") || "—"}. Existing grades with the same name will be updated.</p>
      {res.bad.length > 0 && <div className="note warn small"><b>Will not be saved: {res.bad.length}:</b><ul>{res.bad.slice(0, 8).map((b, i) => <li key={i}>{b}</li>)}</ul></div>}
      <button className="btn primary" disabled={busy || !res.rows.length} onClick={async () => { if (await run(async () => { for (let i = 0; i < res.rows.length; i += 500) { const { error } = await db.from("grades").upsert(res.rows.slice(i, i + 500), { onConflict: "course_id,student_id,title" }); if (error) throw error; } }, "Grades saved")) close(true); }}>Save grades</button></>}
  </Modal>;
}

export default function Grades() {
  const { busy, run } = useAction();
  const courses = useData(loadCourses, []);
  const [course, setCourse] = useState(""), [adding, setAdding] = useState(false), [imp, setImp] = useState(false), [del, setDel] = useState("");
  const [extra, setExtra] = useState<{ course: string; title: string; max: number }[]>([]);
  useEffect(() => { if (!course && courses.data?.length) setCourse(courses.data[0].id); }, [courses.data, course]);
  const { data: d, error, reload } = useData(async () => {
    if (!course) return null;
    const [enr, grades] = await Promise.all([all<{ student_id: string; students: Student }>(() => db.from("enrollments").select("student_id,students(*)").eq("course_id", course).order("student_id")), all<Grade>(() => db.from("grades").select("*").eq("course_id", course).order("id"))]);
    return { students: enr.map((e) => e.students).sort((a, b) => a.full_name.localeCompare(b.full_name, "ar")), grades };
  }, [course]);
  if (!courses.data) return <Loading error={courses.error} />;
  const cols = new Map<string, number>(); d?.grades.forEach((g) => cols.set(g.title, Number(g.max_score))); extra.filter((x) => x.course === course).forEach((x) => { if (!cols.has(x.title)) cols.set(x.title, x.max); });
  const get = (s: string, t: string) => d?.grades.find((g) => g.student_id === s && g.title === t);
  const save = (s: Student, title: string, max: number, input: HTMLInputElement) => {
    const old = get(s.id, title), v = input.value.trim(); if (v === (old ? String(Number(old.score)) : "")) return;
    if (v && !input.checkValidity()) { input.reportValidity(); return; }
    run(async () => {
      if (!v) { if (old) await must(db.from("grades").delete().eq("id", old.id).select("id").single()); }
      else { const { error } = await db.from("grades").upsert({ course_id: course, student_id: s.id, title, score: Number(v), max_score: old ? Number(old.max_score) : max }, { onConflict: "course_id,student_id,title" }); if (error) throw error; }
      await reload();
    }, `Grade saved for ${s.full_name}`);
  };
  const total = (s: string) => { const g = d!.grades.filter((x) => x.student_id === s), m = g.reduce((n, x) => n + Number(x.max_score), 0); return m ? (100 * g.reduce((n, x) => n + Number(x.score), 0)) / m : null; };
  const table = (): Row[] => d!.students.map((s) => ({ "Code": s.code, "Name": s.full_name, ...Object.fromEntries([...cols].map(([t, m]) => [`${t} (${m})`, get(s.id, t) ? Number(get(s.id, t)!.score) : null])) }));
  return <div className="stack wide"><div className="row between no-print"><h1>Grades</h1>{d && d.students.length > 0 && <div className="row"><button className="btn" onClick={() => setImp(true)}>Upload Excel file</button><button className="btn primary" onClick={() => setAdding(true)}>Add assessment</button></div>}</div>
    {!courses.data.length ? <div className="panel"><Empty text="Add a subject first from Subjects and sessions." /></div> : <>
      <div className="form no-print"><Field label="Subject"><select value={course} onChange={(e) => setCourse(e.target.value)}>{courses.data.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field></div>
      <section className="panel stack no-print"><h2>Academic grades</h2>{!d ? <Loading error={error} /> : !d.students.length ? <Empty text="This subject has no students. Add them from Subjects and sessions." /> : !cols.size ? <Empty text="Add an assessment such as Midterm, or upload a grades file." /> : <>
        <div className="scroll"><table><thead><tr><th>Student</th>{[...cols].map(([t, m]) => <th key={t}>{t} <span className="small">out of {m}</span> <button className="btn small danger" style={{ minHeight: 28, padding: "0 8px" }} aria-label={`Delete assessment ${t}`} onClick={() => setDel(t)}>Delete</button></th>)}<th>Total</th></tr></thead><tbody>{d.students.map((s) => <tr key={s.id}><td><b>{s.full_name}</b><div className="small muted">{s.code}</div></td>{[...cols].map(([t, m]) => { const g = get(s.id, t), max = Number(g?.max_score ?? m); return <td key={t}><input key={String(g?.score)} type="number" step="0.01" min={0} max={max} dir="ltr" aria-label={`${t}, ${s.full_name}`} defaultValue={g ? Number(g.score) : ""} onBlur={(e) => save(s, t, m, e.currentTarget)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} /></td>; })}<td className="n">{total(s.id) == null ? "—" : `${num(total(s.id))}%`}</td></tr>)}</tbody></table></div>
        <div className="row between"><span className="small muted">A grade is saved when you leave its box.</span><div className="row"><button className="btn small" onClick={() => exportSheet("Grades", [{ name: "Grades", rows: table() }], "xlsx")}>Export Excel</button><button className="btn small" onClick={() => exportSheet("Grades", [{ name: "Grades", rows: table() }], "csv")}>Export CSV</button></div></div></>}</section>
      {course && <AttendanceGrades key={course} course={course} name={courses.data.find((c) => c.id === course)?.name ?? ""} />}</>}
    {adding && <Modal title="New assessment" onClose={() => setAdding(false)}><form className="form" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); setExtra([...extra, { course, title: String(f.get("title")).trim(), max: Number(f.get("max")) }]); setAdding(false); }}><Field label="Assessment name"><input name="title" required maxLength={80} placeholder="Midterm" /></Field><Field label="Maximum grade"><input name="max" type="number" min={1} max={99999} step="0.5" required defaultValue={30} /></Field><button className="btn primary all">Add column</button></form></Modal>}
    {imp && d && <Import course={course} students={d.students} close={(s) => { setImp(false); if (s) reload(); }} />}
    {del && <Confirm title={`Delete assessment ${del}`} text="Every student's grade in this assessment will be permanently deleted." action="Delete assessment" onClose={() => setDel("")} onYes={async () => { const { error } = await db.from("grades").delete().eq("course_id", course).eq("title", del); if (error) throw error; setExtra(extra.filter((x) => x.title !== del || x.course !== course)); await reload(); }} />}
    {busy && <span className="small muted" role="status">Saving…</span>}
  </div>;
}
