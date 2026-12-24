"use client";
import { useState } from "react";
import { useMe } from "@/components/session";
import { Confirm, Empty, Field, Loading, Modal, useAction } from "@/components/ui";
import { all, db, must, useData, type Course, type Lecture, type Profile, type Student } from "@/lib/db";
import { clock, DAYS, today, WEEK } from "@/lib/format";

type Enr = { course_id: string; student_id: string };
const load = async () => {
  const [courses, lectures, students, enr, people] = await Promise.all([
    all<Course>(() => db.from("courses").select("*").order("created_at").order("id")), all<Lecture>(() => db.from("lectures").select("*").order("start_time").order("id")),
    all<Student>(() => db.from("students").select("*").order("full_name").order("id")), all<Enr>(() => db.from("enrollments").select("course_id,student_id").order("course_id").order("student_id")),
    all<Profile>(() => db.from("profiles").select("*").order("full_name").order("id")),
  ]);
  return { courses, lectures, students, enr, people };
};
const add = (t: string, m: number) => { const [h, x] = t.split(":").map(Number), v = Math.max(0, Math.min(1439, h * 60 + x + m)); return `${String(Math.floor(v / 60)).padStart(2, "0")}:${String(v % 60).padStart(2, "0")}`; };
const rules = (l: Pick<Lecture, "start_time" | "open_before_min" | "late_after_min" | "absent_after_min">) =>
  `يفتح التسجيل ${clock(add(l.start_time, -l.open_before_min))}، حاضر حتى ${clock(add(l.start_time, l.late_after_min))}، متأخر حتى ${clock(add(l.start_time, l.absent_after_min))}، وبعدها غائب.`;

function LectureForm({ course, lecture, groups, close }: { course: Course; lecture?: Lecture; groups: string[]; close: (saved?: boolean) => void }) {
  const { busy, run } = useAction();
  const [f, set] = useState({ title: lecture?.title ?? course.name, room: lecture?.room ?? "", group_name: lecture?.group_name ?? "", weekdays: lecture?.weekdays ?? [] as number[], start_time: lecture?.start_time.slice(0, 5) ?? "09:00", end_time: lecture?.end_time.slice(0, 5) ?? "11:00", from_date: lecture?.from_date ?? today(), until_date: lecture?.until_date ?? "", open_before_min: lecture?.open_before_min ?? 15, late_after_min: lecture?.late_after_min ?? 10, absent_after_min: lecture?.absent_after_min ?? 30 });
  const up = (p: Partial<typeof f>) => set((o) => ({ ...o, ...p }));
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const row = { ...f, course_id: course.id, title: f.title.trim(), room: f.room.trim() || null, group_name: f.group_name.trim() || null, until_date: f.until_date || null };
    if (await run(() => must(lecture ? db.from("lectures").update(row).eq("id", lecture.id).select("id").single() : db.from("lectures").insert(row).select("id").single()), "تم حفظ المحاضرة")) close(true);
  };
  const n = (k: "open_before_min" | "late_after_min" | "absent_after_min", label: string) => <Field label={label}><input type="number" min={0} max={k === "open_before_min" ? 180 : 600} required value={f[k]} onChange={(e) => up({ [k]: +e.target.value })} /></Field>;
  return <Modal title={lecture ? "تعديل المحاضرة" : `محاضرة جديدة في ${course.name}`} onClose={() => close()}><form className="form" onSubmit={save}>
    <Field label="عنوان المحاضرة" all><input required maxLength={120} value={f.title} onChange={(e) => up({ title: e.target.value })} /></Field>
    <div className="field all"><span>الأيام</span><div className="row">{WEEK.map((d) => <label className="check" key={d}><input type="checkbox" checked={f.weekdays.includes(d)} onChange={(e) => up({ weekdays: e.target.checked ? [...f.weekdays, d] : f.weekdays.filter((x) => x !== d) })} />{DAYS[d]}</label>)}</div></div>
    <Field label="تبدأ"><input type="time" required value={f.start_time} onChange={(e) => up({ start_time: e.target.value })} /></Field>
    <Field label="تنتهي"><input type="time" required value={f.end_time} onChange={(e) => up({ end_time: e.target.value })} /></Field>
    <Field label="المجموعة" hint="اتركها فارغة لكل طلاب المادة"><input list="groups" maxLength={60} value={f.group_name} onChange={(e) => up({ group_name: e.target.value })} /></Field>
    <Field label="القاعة"><input maxLength={60} value={f.room} onChange={(e) => up({ room: e.target.value })} /></Field>
    <Field label="من تاريخ"><input type="date" required value={f.from_date} onChange={(e) => up({ from_date: e.target.value })} /></Field>
    <Field label="إلى تاريخ" hint="اختياري. لمحاضرة واحدة اجعله نفس اليوم."><input type="date" min={f.from_date} value={f.until_date} onChange={(e) => up({ until_date: e.target.value })} /></Field>
    <h3 className="all">قواعد الحضور بالدقائق</h3>
    {n("open_before_min", "فتح التسجيل قبل البداية")}{n("late_after_min", "متأخر بعد")}{n("absent_after_min", "غائب بعد")}
    <p className="note small all">{f.start_time && rules(f)}</p>
    <datalist id="groups">{groups.map((g) => <option key={g} value={g} />)}</datalist>
    <button className="btn primary all" disabled={busy || !f.weekdays.length || f.absent_after_min < f.late_after_min || f.end_time <= f.start_time}>حفظ المحاضرة</button>
    {!f.weekdays.length && <small className="all muted">اختر يومًا واحدًا على الأقل.</small>}
    {f.end_time <= f.start_time && <small className="all muted">وقت النهاية يجب أن يكون بعد وقت البداية.</small>}
    {f.absent_after_min < f.late_after_min && <small className="all muted">حد الغياب يجب ألا يقل عن حد التأخير.</small>}
  </form></Modal>;
}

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
    }, "تم حفظ طلاب المادة")) close(true);
  };
  return <Modal title={`طلاب ${course.name}`} onClose={() => close()}>
    {!students.length ? <Empty text="أضف الطلاب أولًا من صفحة الطلاب والبصمات." /> : <>
      <input placeholder="ابحث بالاسم أو الكود أو المجموعة" aria-label="بحث" value={q} onChange={(e) => setQ(e.target.value)} />
      {groups.length > 0 && <div className="row">{groups.map((g) => <button key={g} className="btn small" onClick={() => setSel(new Set([...sel, ...students.filter((s) => s.group_name === g).map((s) => s.id)]))}>إضافة مجموعة {g}</button>)}</div>}
      <div style={{ maxHeight: 320, overflowY: "auto" }}>{shown.map((s) => <label className="check" key={s.id}><input type="checkbox" checked={sel.has(s.id)} onChange={(e) => { const n = new Set(sel); if (e.target.checked) n.add(s.id); else n.delete(s.id); setSel(n); }} /><span>{s.full_name} <span className="muted small">{s.code}{s.group_name && `، ${s.group_name}`}</span></span></label>)}</div>
      <button className="btn primary" disabled={busy} onClick={save}>حفظ {sel.size} طالب</button></>}
  </Modal>;
}

export default function Courses() {
  const me = useMe();
  const { data: d, error, reload } = useData(load, []);
  const { busy, run } = useAction();
  const [edit, setEdit] = useState<Partial<Course>>();
  const [lec, setLec] = useState<{ course: Course; lecture?: Lecture }>();
  const [mem, setMem] = useState<Course>();
  const [del, setDel] = useState<{ table: "courses" | "lectures"; id: string; name: string }>();
  const groups = [...new Set(d?.students.map((s) => s.group_name).filter(Boolean))] as string[];
  const closed = (fn: (v: undefined) => void) => (saved?: boolean) => { fn(undefined); if (saved) reload(); };
  return <div className="stack wide">
    <div className="row between"><h1>المواد والمحاضرات</h1><button className="btn primary" onClick={() => setEdit({})}>إضافة مادة</button></div>
    {!d ? <Loading error={error} /> : !d.courses.length ? <div className="panel"><Empty text="أضف أول مادة، ثم حدد مواعيد محاضراتها. الجهاز يستخدم هذه المواعيد ليعرف أين يسجل كل بصمة."><button className="btn primary" onClick={() => setEdit({})}>إضافة مادة</button></Empty></div> :
      d.courses.map((c) => { const L = d.lectures.filter((l) => l.course_id === c.id), n = d.enr.filter((e) => e.course_id === c.id).length; return <section className="panel stack" key={c.id}>
        <div className="row between"><div><h2>{c.name} {c.code && <span className="muted small">{c.code}</span>}</h2>{me.role === "admin" && <span className="small muted">{d.people.find((p) => p.id === c.lecturer_id)?.full_name}</span>}</div>
          <div className="row"><button className="btn small" onClick={() => setMem(c)}>الطلاب ({n})</button><button className="btn small" onClick={() => setLec({ course: c })}>إضافة محاضرة</button><button className="btn small" onClick={() => setEdit(c)}>تعديل</button><button className="btn small danger" onClick={() => setDel({ table: "courses", id: c.id, name: c.name })}>حذف</button></div></div>
        {n === 0 && L.length > 0 && <p className="note warn small">لا يوجد طلاب في هذه المادة، فلن تُسجل أي بصمة لها. اضغط «الطلاب» لإضافتهم.</p>}
        {L.length ? <div className="scroll"><table><thead><tr><th>المحاضرة</th><th>الموعد</th><th>قواعد الحضور</th><th /></tr></thead><tbody>{L.map((l) => <tr key={l.id}><td><b>{l.title}</b><div className="small muted">{[l.group_name ? `مجموعة ${l.group_name}` : "كل الطلاب", l.room].filter(Boolean).join("، ")}</div></td><td>{WEEK.filter((x) => l.weekdays.includes(x)).map((x) => DAYS[x]).join("، ")}<div className="small muted">{clock(l.start_time)} إلى {clock(l.end_time)}</div></td><td className="small">{rules(l)}</td><td><div className="row"><button className="btn small" onClick={() => setLec({ course: c, lecture: l })}>تعديل</button><button className="btn small danger" onClick={() => setDel({ table: "lectures", id: l.id, name: l.title })}>حذف</button></div></td></tr>)}</tbody></table></div> : <Empty text="لا توجد محاضرات في هذه المادة بعد." />}
      </section>; })}
    {edit && d && <Modal title={edit.id ? "تعديل المادة" : "مادة جديدة"} onClose={() => setEdit(undefined)}><form className="stack" onSubmit={async (e) => {
      e.preventDefault(); const f = new FormData(e.currentTarget); const row = { name: String(f.get("name")).trim(), code: String(f.get("code")).trim() || null, lecturer_id: String(f.get("lecturer") ?? me.id) };
      if (await run(async () => { const c = await must(edit.id ? db.from("courses").update(row).eq("id", edit.id).select("*").single() : db.from("courses").insert(row).select("*").single()) as Course; await reload(); if (!edit.id) setLec({ course: c }); }, "تم حفظ المادة")) setEdit(undefined);
    }}><Field label="اسم المادة"><input name="name" required maxLength={120} defaultValue={edit.name} /></Field><Field label="كود المادة" hint="اختياري"><input name="code" maxLength={40} defaultValue={edit.code ?? ""} /></Field>
      {me.role === "admin" && <Field label="المحاضر"><select name="lecturer" defaultValue={edit.lecturer_id ?? me.id}>{d.people.filter((p) => p.status === "active").map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select></Field>}
      <button className="btn primary" disabled={busy}>حفظ المادة</button></form></Modal>}
    {lec && <LectureForm {...lec} groups={groups} close={closed(setLec)} />}
    {mem && d && <Members course={mem} students={d.students} enrolled={new Set(d.enr.filter((e) => e.course_id === mem.id).map((e) => e.student_id))} close={closed(setMem)} />}
    {del && <Confirm title={`حذف ${del.name}`} text={del.table === "courses" ? "سيُحذف كل حضور ودرجات هذه المادة نهائيًا، ولا يمكن التراجع." : "تتوقف المحاضرة عن الظهور في الجدول. سجل الحضور السابق يبقى محفوظًا."} action="حذف" onClose={() => setDel(undefined)} onYes={async () => { await must(db.from(del.table).delete().eq("id", del.id).select("id").single()); await reload(); }} />}
  </div>;
}
