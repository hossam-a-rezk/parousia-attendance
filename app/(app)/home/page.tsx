"use client";
import Link from "next/link";
import { useMe } from "@/components/session";
import { Empty, Lcd, Loading } from "@/components/ui";
import { all, attendanceFor, db, DEVICE_COLS, isOnline, must, useData, type Course, type Device, type Scan, type Session, type Student } from "@/lib/db";
import { ago, time, today } from "@/lib/format";

const RESULT: Record<string, [string, string]> = { present: ["present", "Present"], late: ["late", "Late"], absent: ["absent", "Arrived after the absence limit"], duplicate: ["", "Already recorded"], no_lecture: ["", "No session now"], unknown: ["absent", "Fingerprint not linked to a student"] };

async function load() {
  const count = async (t: string) => { const { count, error } = await db.from(t).select("*", { count: "exact", head: true }); if (error) throw error; return count ?? 0; };
  const [courses, sessions, devices, scans, lectures, students, fingers] = await Promise.all([
    all<Course>(() => db.from("courses").select("*").order("id")),
    must(db.from("sessions").select("*").eq("session_date", today()).order("starts_at")) as Promise<Session[]>,
    must(db.from("devices").select(DEVICE_COLS).order("created_at")) as Promise<Device[]>,
    must(db.from("scan_events").select("*").order("id", { ascending: false }).limit(12)) as Promise<Scan[]>,
    count("lectures"), count("students"), count("fingerprints"),
  ]);
  const ids = [...new Set(scans.map((s) => s.student_id).filter(Boolean))] as string[];
  const [names, marks] = await Promise.all([ids.length ? must(db.from("students").select("id,full_name").in("id", ids)) as Promise<Student[]> : [], attendanceFor(sessions.map((s) => s.id))]);
  return { courses, sessions, devices, scans, lectures, students, fingers, names: new Map(names.map((s) => [s.id, s.full_name])), marks };
}

export default function Home() {
  const me = useMe();
  const { data: d, error } = useData(load, [], 5000);
  if (!d) return <Loading error={error} />;
  const connected = d.devices.some((x) => x.last_seen_at);
  const steps: [boolean, string, string, string, string][] = [
    [connected, "Connect the fingerprint reader", "By USB cable or Wi-Fi. The software installs from the browser.", "/devices", "Connect reader"],
    [d.lectures > 0, "Add subjects and sessions", "Set the day, the time and the delay rules.", "/courses", "Add subject"],
    [d.students > 0, "Add students", "One by one, or upload an Excel file.", "/students", "Add students"],
    [d.fingers > 0, "Enroll fingerprints", "Choose a student, who then touches the reader twice.", "/students", "Enroll fingerprints"],
  ];
  const ready = steps.every((s) => s[0]), next = steps.findIndex((s) => !s[0]), now = Date.now(), last = d.scans[0];
  const course = new Map(d.courses.map((c) => [c.id, c.name]));
  return <div className="stack wide">
    <div className="row between"><h1>Welcome, {me.full_name}</h1>{error && <span className="pill absent">{error}</span>}</div>
    {!ready && <section className="panel stack"><h2>Get started</h2><ol className="steps">{steps.map(([done, title, text, href, action], i) => <li key={title} className={done ? "done" : ""}><span className="dot">{done ? "✓" : i + 1}</span><div className="row between"><div><h3>{title}</h3><p className="muted small">{text}</p></div>{!done && <Link className={`btn small ${i === next ? "primary" : ""}`} href={href}>{action}</Link>}</div></li>)}</ol></section>}
    <div className="cols">
      <section className="panel stack"><h2>Today's sessions</h2>
        {!d.sessions.length ? <Empty text="No sessions today."><Link className="btn" href="/courses">View schedule</Link></Empty> :
          <div className="scroll"><table><tbody>{d.sessions.map((s) => { const m = d.marks.filter((a) => a.session_id === s.id && a.status !== "absent").length; const open = now >= Date.parse(s.opens_at) && now <= Date.parse(s.ends_at); return <tr key={s.id}><td><b>{s.title}</b><div className="small muted">{course.get(s.course_id)}{s.group_name && `, group ${s.group_name}`}</div></td><td className="n">{time(s.starts_at)}</td><td><span className={`pill ${open ? "on" : ""}`}>{open ? "Check-in open" : now < Date.parse(s.opens_at) ? `Opens ${time(s.opens_at)}` : "Ended"}</span></td><td className="n">{m} attended</td><td><Link href={`/attendance?session=${s.id}&course=${s.course_id}`}>Open sheet</Link></td></tr>; })}</tbody></table></div>}
      </section>
      <section className="panel stack"><h2>Reader screen</h2>
        <Lcd a={last && now - Date.parse(last.created_at) < 20_000 ? last.line1 : "System Ready"} b={last && now - Date.parse(last.created_at) < 20_000 ? last.line2 : "put your finger"} />
        {d.devices.length ? d.devices.map((x) => <div className="row between" key={x.id}><span>{x.name}</span><span className={`pill ${isOnline(x) ? (x.sensor_ok === false ? "late" : "on") : "absent"}`}>{isOnline(x) ? (x.sensor_ok === false ? "Sensor not answering" : "Connected") : `Not connected, ${ago(x.last_seen_at)}`}</span></div>) : <Link className="btn" href="/devices">Connect a reader</Link>}
      </section>
    </div>
    <section className="panel stack"><h2>Latest scans</h2>
      {!d.scans.length ? <Empty text="Scans appear here the moment they happen on the reader." /> : <div className="scroll"><table><tbody>{d.scans.map((s) => { const [c, t] = RESULT[s.result] ?? ["", s.result]; return <tr key={s.id}><td className="n">{time(s.created_at)}</td><td>{s.student_id ? d.names.get(s.student_id) ?? "Student" : `Fingerprint ${s.finger_id}`}</td><td><span className={`pill ${c}`}>{t}</span></td></tr>; })}</tbody></table></div>}
    </section>
  </div>;
}
