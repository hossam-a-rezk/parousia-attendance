"use client";
import { useEffect, useState } from "react";
import { Empty, Field, Loading, useAction } from "@/components/ui";
import { all, attendanceFor, db, must, useData, type Course, type Session, type Status, type Student } from "@/lib/db";
import { day, STATUS, time } from "@/lib/format";
import { exportSheet } from "@/lib/sheet";

const SOURCE = { device: "By fingerprint", manual: "Manual", auto: "Automatic" };

export default function AttendancePage() {
  const { busy, run } = useAction();
  const [course, setCourse] = useState(""), [session, setSession] = useState("");
  const courses = useData(() => all<Course>(() => db.from("courses").select("*").order("name").order("id")), []);
  useEffect(() => { const q = new URLSearchParams(location.search); setCourse(q.get("course") ?? ""); setSession(q.get("session") ?? ""); }, []);
  useEffect(() => { if (!course && courses.data?.length && !new URLSearchParams(location.search).get("course")) setCourse(courses.data[0].id); }, [courses.data, course]);
  const sessions = useData(async () => course ? await must(db.from("sessions").select("*").eq("course_id", course).order("starts_at", { ascending: false }).limit(200)) as Session[] : [], [course]);
  const cur = sessions.data?.find((s) => s.id === session) ?? sessions.data?.[0];
  const sheet = useData(async () => {
    if (!cur) return null;
    const [enr, marks] = await Promise.all([all<{ student_id: string; students: Student }>(() => db.from("enrollments").select("student_id,students(*)").eq("course_id", cur.course_id).order("student_id")), attendanceFor([cur.id])]);
    const by = new Map(marks.map((m) => [m.student_id, m]));
    return enr.map((e) => ({ s: e.students, m: by.get(e.student_id) })).filter((r) => r.m || !cur.group_name || r.s.group_name === cur.group_name).sort((a, b) => a.s.full_name.localeCompare(b.s.full_name, "ar"));
  }, [cur?.id], 5000);
  const rows = sheet.data ?? [], n = (s: Status) => rows.filter((r) => r.m?.status === s).length;
  const table = () => rows.map((r) => ({ "Code": r.s.code, "Name": r.s.full_name, "Group": r.s.group_name, "Status": r.m ? STATUS[r.m.status] : "Not recorded", "Check-in time": r.m?.scanned_at ? time(r.m.scanned_at) : "", "Minutes late": r.m?.delay_min ?? null }));
  const name = cur ? `Attendance ${cur.title} ${cur.session_date}` : "";
  if (!courses.data) return <Loading error={courses.error} />;
  return <div className="stack wide">
    <div className="row between"><h1>Attendance</h1>{rows.length > 0 && <div className="row no-print"><button className="btn small" onClick={() => exportSheet(name, [{ name: "Attendance", rows: table() }], "xlsx")}>Excel</button><button className="btn small" onClick={() => exportSheet(name, [{ name: "Attendance", rows: table() }], "csv")}>CSV</button><button className="btn small" onClick={() => print()}>PDF</button></div>}</div>
    <div className="form no-print"><Field label="Subject"><select value={course} onChange={(e) => { setCourse(e.target.value); setSession(""); }}>{courses.data.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      <Field label="Session"><select value={cur?.id ?? ""} onChange={(e) => setSession(e.target.value)}>{sessions.data?.map((s) => <option key={s.id} value={s.id}>{day(s.session_date)}, {time(s.starts_at)}, {s.title}</option>)}</select></Field></div>
    {!sessions.data ? <Loading error={sessions.error} /> : !cur ? <div className="panel"><Empty text="The attendance sheet is created automatically on the day of the session." /></div> : <section className="panel stack">
      <div className="row between"><div><h2>{cur.title}</h2><span className="muted small">{day(cur.session_date)}, {time(cur.starts_at)} to {time(cur.ends_at)}</span></div><div className="legend"><span className="pill present">Present {n("present")}</span><span className="pill late">Late {n("late")}</span><span className="pill absent">Absent {n("absent")}</span><span className="pill">Not recorded {rows.filter((r) => !r.m).length}</span></div></div>
      {!sheet.data ? <Loading error={sheet.error} /> : !rows.length ? <Empty text="No students in this session. Add them from Subjects and sessions." /> : <div className="scroll"><table><thead><tr><th>Student</th><th>Check-in time</th><th>Delay</th><th>Status</th></tr></thead><tbody>{rows.map(({ s, m }) => <tr key={s.id}><td><b>{s.full_name}</b><div className="small muted">{s.code}</div></td><td className="n">{m?.scanned_at ? time(m.scanned_at) : "—"}{m && <div className="small muted">{SOURCE[m.source]}</div>}</td><td className="n">{m && m.delay_min > 0 ? `${m.delay_min} min` : "—"}</td><td><span className="print-only">{m ? STATUS[m.status] : "Not recorded"}</span><div className="seg no-print">{(["present", "late", "absent"] as const).map((k) => <button key={k} className={k} disabled={busy} aria-pressed={m?.status === k} onClick={() => m?.status !== k && run(async () => { const { error } = await db.rpc("set_attendance", { p_session: cur.id, p_student: s.id, p_status: k }); if (error) throw error; await sheet.reload(); }, `${s.full_name}: ${STATUS[k]}`)}>{STATUS[k]}</button>)}</div></td></tr>)}</tbody></table></div>}
      {!cur.finalized && <p className="small muted no-print">When the session ends, everyone who did not scan is marked absent automatically.</p>}
    </section>}
  </div>;
}
