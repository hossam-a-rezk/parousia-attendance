"use client";
import { useState } from "react";
import { useMe } from "@/components/session";
import { SessionForm } from "@/components/session-form";
import { Confirm, Empty, Field, Loading, Modal, useAction } from "@/components/ui";
import { all, db, must, useData, type Course, type Lecture, type Profile, type Student } from "@/lib/db";
import { clock, DAYS, WEEK } from "@/lib/format";
import { rules } from "@/lib/time";

type Enr = { course_id: string; student_id: string };
const load = async () => {
  const [courses, lectures, students, enr, people] = await Promise.all([
    all<Course>(() => db.from("courses").select("*").order("created_at").order("id")), all<Lecture>(() => db.from("lectures").select("*").order("start_time").order("id")),
    all<Student>(() => db.from("students").select("*").order("full_name").order("id")), all<Enr>(() => db.from("enrollments").select("course_id,student_id").order("course_id").order("student_id")),
    all<Profile>(() => db.from("profiles").select("*").order("full_name").order("id")),
  ]);
  return { courses, lectures, students, enr, people };
};
function Members({ course, students, enrolled, close }: { course: Course; students: Student[]; enrolled: Set<string>; close: (saved?: boolean) => void }) {
  const { busy, run } = useAction();
  const [sel, setSel] = useState(new Set(enrolled));
  const [q, setQ] = useState("");
  const groups = [...new Set(students.map((s) => s.group_name).filter(Boolean))] as string[];
  const shown = students.filter((s) => `${s.full_name} ${s.code} ${s.group_name ?? ""}`.toLowerCase().includes(q.toLowerCase()));
  const save = async () => {
    const plus = [...sel].filter((x) => !enrolled.has(x)), minus = [...enrolled].filter((x) => !sel.has(x));
    if (await run(async () => {
      if (plus.length) { const { error } = await db.from("enrollments").insert(plus.map((student_id) => ({ course_id: course.id, student_id }))); if (error) throw error; }
      for (let i = 0; i < minus.length; i += 80) { const { error } = await db.from("enrollments").delete().eq("course_id", course.id).in("student_id", minus.slice(i, i + 80)); if (error) throw error; }
    }, "Subject students saved")) close(true);
  };
  return <Modal title={`Students in ${course.name}`} onClose={() => close()}>
    {!students.length ? <Empty text="Add students first from Students and fingerprints." /> : <>
      <input placeholder="Search by name, code or group" aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} />
      {groups.length > 0 && <div className="row">{groups.map((g) => <button key={g} className="btn small" onClick={() => setSel(new Set([...sel, ...students.filter((s) => s.group_name === g).map((s) => s.id)]))}>Add group {g}</button>)}</div>}
      <div style={{ maxHeight: 320, overflowY: "auto" }}>{shown.map((s) => <label className="check" key={s.id}><input type="checkbox" checked={sel.has(s.id)} onChange={(e) => { const n = new Set(sel); if (e.target.checked) n.add(s.id); else n.delete(s.id); setSel(n); }} /><span>{s.full_name} <span className="muted small">{s.code}{s.group_name && `, ${s.group_name}`}</span></span></label>)}</div>
      <button className="btn primary" disabled={busy} onClick={save}>Save {sel.size} students</button></>}
  </Modal>;
}

export default function Courses() {
  const me = useMe();
  const { data: d, error, reload } = useData(load, []);
  const { busy, run } = useAction();
  const [edit, setEdit] = useState<Partial<Course>>();
  const [lec, setLec] = useState<{ course?: Course; lecture?: Lecture }>();
  const [mem, setMem] = useState<Course>();
  const [del, setDel] = useState<{ table: "courses" | "lectures"; id: string; name: string }>();
  const groups = [...new Set(d?.students.map((s) => s.group_name).filter(Boolean))] as string[];
  const closed = (fn: (v: undefined) => void) => (saved?: boolean) => { fn(undefined); if (saved) reload(); };
  return <div className="stack wide">
    <div className="row between"><h1>Subjects and sessions</h1><div className="row"><button className="btn" onClick={() => setEdit({})}>Add subject</button><button className="btn primary" onClick={() => setLec({})}>Add session</button></div></div>
    {!d ? <Loading error={error} /> : !d.courses.length ? <div className="panel"><Empty text="Add your first session. The reader uses this schedule to know where each fingerprint belongs."><button className="btn primary" onClick={() => setLec({})}>Add session</button></Empty></div> :
      d.courses.map((c) => { const L = d.lectures.filter((l) => l.course_id === c.id), n = d.enr.filter((e) => e.course_id === c.id).length; return <section className="panel stack" key={c.id}>
        <div className="row between"><div><h2>{c.name} {c.code && <span className="muted small">{c.code}</span>}</h2>{me.role === "admin" && <span className="small muted">{d.people.find((p) => p.id === c.lecturer_id)?.full_name}</span>}</div>
          <div className="row"><button className="btn small" onClick={() => setMem(c)}>Students ({n})</button><button className="btn small" onClick={() => setLec({ course: c })}>Add session</button><button className="btn small" onClick={() => setEdit(c)}>Edit</button><button className="btn small danger" onClick={() => setDel({ table: "courses", id: c.id, name: c.name })}>Delete</button></div></div>
        {n === 0 && L.length > 0 && <p className="note warn small">This subject has no students, so no scans will be recorded for it. Press Students to add them.</p>}
        {L.length ? <div className="scroll"><table><thead><tr><th>Session</th><th>Schedule</th><th>Attendance rules</th><th /></tr></thead><tbody>{L.map((l) => <tr key={l.id}><td><b>{l.title}</b><div className="small muted">{[l.group_name ? `Group ${l.group_name}` : "All students", l.room].filter(Boolean).join(", ")}</div></td><td>{WEEK.filter((x) => l.weekdays.includes(x)).map((x) => DAYS[x]).join(", ")}<div className="small muted">{clock(l.start_time)} to {clock(l.end_time)}</div></td><td className="small">{rules(l)}</td><td><div className="row"><button className="btn small" onClick={() => setLec({ course: c, lecture: l })}>Edit</button><button className="btn small danger" onClick={() => setDel({ table: "lectures", id: l.id, name: l.title })}>Delete</button></div></td></tr>)}</tbody></table></div> : <Empty text="No sessions in this subject yet." />}
      </section>; })}
    {edit && d && <Modal title={edit.id ? "Edit subject" : "New subject"} onClose={() => setEdit(undefined)}><form className="stack" onSubmit={async (e) => {
      e.preventDefault(); const f = new FormData(e.currentTarget); const row = { name: String(f.get("name")).trim(), code: String(f.get("code")).trim() || null, lecturer_id: String(f.get("lecturer") ?? me.id) };
      if (await run(async () => { const c = await must(edit.id ? db.from("courses").update(row).eq("id", edit.id).select("*").single() : db.from("courses").insert(row).select("*").single()) as Course; await reload(); if (!edit.id) setLec({ course: c }); }, "Subject saved")) setEdit(undefined);
    }}><Field label="Subject name"><input name="name" required maxLength={120} defaultValue={edit.name} /></Field><Field label="Subject code" hint="Optional"><input name="code" maxLength={40} defaultValue={edit.code ?? ""} /></Field>
      {me.role === "admin" && <Field label="Lecturer"><select name="lecturer" defaultValue={edit.lecturer_id ?? me.id}>{d.people.filter((p) => p.status === "active").map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select></Field>}
      <button className="btn primary" disabled={busy}>Save subject</button></form></Modal>}
    {lec && d && <SessionForm {...lec} courses={d.courses} groups={groups} close={closed(setLec)} />}
    {mem && d && <Members course={mem} students={d.students} enrolled={new Set(d.enr.filter((e) => e.course_id === mem.id).map((e) => e.student_id))} close={closed(setMem)} />}
    {del && <Confirm title={`Delete ${del.name}`} text={del.table === "courses" ? "All attendance and grades of this subject will be permanently deleted. This cannot be undone." : "The session disappears from the schedule. Past attendance is kept."} action="Delete" onClose={() => setDel(undefined)} onYes={async () => { await must(db.from(del.table).delete().eq("id", del.id).select("id").single()); await reload(); }} />}
  </div>;
}
