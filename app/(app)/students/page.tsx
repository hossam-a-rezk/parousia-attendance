"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Confirm, Empty, Field, Lcd, Loading, Modal, useAction } from "@/components/ui";
import { all, db, DEVICE_COLS, isOnline, must, useData, type Course, type Device, type Finger, type Student } from "@/lib/db";
import { column, exportSheet, readSheet } from "@/lib/sheet";

const load = async () => {
  const [students, courses, enr, devices, fingers] = await Promise.all([
    all<Student>(() => db.from("students").select("*").order("full_name").order("id")), all<Course>(() => db.from("courses").select("*").order("name").order("id")),
    all<{ course_id: string; student_id: string }>(() => db.from("enrollments").select("course_id,student_id").order("course_id").order("student_id")),
    must(db.from("devices").select(DEVICE_COLS).order("created_at")) as Promise<Device[]>, all<Finger>(() => db.from("fingerprints").select("*").order("device_id").order("finger_id")),
  ]);
  return { students, courses, enr, devices, fingers };
};
type Data = Awaited<ReturnType<typeof load>>;

const WHY: Record<string, string> = { TIMEOUT: "Time ran out before a finger was placed.", UNCLEAR: "The image was not clear. Clean the finger and the sensor.", MISMATCH: "The two reads did not match. Use the same finger both times.", STORE: "The sensor could not store the fingerprint.", EXPIRED: "The reader did not answer. Check that it is powered and connected." };
const why = (m: string | null) => m?.startsWith("DUPLICATE:") ? `This finger is already stored on the reader as number ${m.slice(10)}. Link that number to the student below, or use another finger.` : WHY[m ?? ""] ?? "The fingerprint was not saved.";

function FingerModal({ student, data, reload, close }: { student: Student; data: Data; reload: () => Promise<void>; close: () => void }) {
  const { busy, run } = useAction();
  const mine = data.fingers.filter((f) => f.student_id === student.id);
  const [dev, setDev] = useState(() => (data.devices.find(isOnline) ?? data.devices[0])?.id ?? "");
  const [cmd, setCmd] = useState<number>();
  const [state, setState] = useState<{ status: string; message: string | null }>();
  const [number, setNumber] = useState("");
  const device = data.devices.find((d) => d.id === dev);
  const free = device?.used_slots.filter((n) => !data.fingers.some((f) => f.device_id === dev && f.finger_id === n)) ?? [];
  useEffect(() => {
    if (!cmd) return;
    let live = true;
    const t = setInterval(async () => {
      const { data: c } = await db.from("device_commands").select("status,message").eq("id", cmd).maybeSingle();
      if (!live || !c) return;
      setState(c);
      if (c.status === "done" || c.status === "failed") { clearInterval(t); setCmd(undefined); if (c.status === "done") reload(); }
    }, 1500);
    const stop = setTimeout(() => { if (live) { setState({ status: "failed", message: "EXPIRED" }); setCmd(undefined); } }, 240_000);
    return () => { live = false; clearInterval(t); clearTimeout(stop); };
  }, [cmd, reload]);
  const here = mine.find((f) => f.device_id === dev);
  return <Modal title={`Fingerprint: ${student.full_name}`} onClose={close}>
    {!data.devices.length ? <Empty text="Connect a fingerprint reader first, then come back to enroll students."><Link className="btn primary" href="/devices">Connect a reader</Link></Empty> : <>
      <Field label="Reader"><select value={dev} disabled={!!cmd} onChange={(e) => { setDev(e.target.value); setState(undefined); }}>{data.devices.map((d) => <option key={d.id} value={d.id}>{d.name} ({isOnline(d) ? "Connected" : "Not connected"})</option>)}</select></Field>
      {here && !cmd && <div className="row between note"><span>Stored on this reader as number <b>{here.finger_id}</b></span><button className="btn small danger" disabled={busy} onClick={() => run(async () => { await must(db.from("fingerprints").delete().eq("device_id", dev).eq("finger_id", here.finger_id).select("finger_id").single()); setState(undefined); await reload(); }, "Fingerprint deleted")}>Delete fingerprint</button></div>}
      {cmd ? <div className="stack" role="status"><Lcd a={state?.status === "sent" ? "NEW FINGERPRINT" : "Please wait"} b={state?.status === "sent" ? "Put finger" : ""} /><p>{state?.status === "sent" ? "The reader is ready. Place the finger, lift it when the screen asks, then place the same finger again." : "Waiting for the reader. This takes a few seconds."}</p></div>
        : <>{state?.status === "done" && <p className="note">Fingerprint saved and linked to the student.</p>}{state?.status === "failed" && <p className="note bad">{why(state.message)}</p>}
          {state?.status !== "done" && <button className="btn primary" disabled={busy || !device || !isOnline(device)} onClick={() => run(async () => { setState(undefined); setCmd(await must(db.rpc("request_enroll", { p_student: student.id, p_device: dev })) as number); })}>{here ? "Enroll again" : "Enroll fingerprint now"}</button>}
          {device && !isOnline(device) && <p className="small muted">The reader is not connected. Turn it on and wait for System Ready on its screen.</p>}</>}
      {!here && !cmd && <details><summary>Is the fingerprint already on the sensor?</summary><form className="stack tight" style={{ paddingTop: 12 }} onSubmit={(e) => { e.preventDefault(); run(async () => { await must(db.from("fingerprints").insert({ device_id: dev, finger_id: +number, student_id: student.id }).select("finger_id").single()); setState(undefined); await reload(); }, "Number linked to the student"); }}>
        <Field label="Fingerprint number on the reader" hint={free.length ? `Stored numbers without a student: ${free.slice(0, 20).join(", ")}` : "The number the fingerprint was stored under"}><input type="number" min={0} max={999} required value={number} onChange={(e) => setNumber(e.target.value)} list="slots" /></Field><datalist id="slots">{free.map((n) => <option key={n} value={n} />)}</datalist><button className="btn" disabled={busy}>Link number</button></form></details>}
    </>}
  </Modal>;
}

function Import({ data, close }: { data: Data; close: (saved?: boolean) => void }) {
  const { busy, run } = useAction();
  const [rows, setRows] = useState<{ code: string; full_name: string; group_name: string | null; phone: string | null; lcd_name: string | null }[]>();
  const [problem, setProblem] = useState("");
  const [course, setCourse] = useState("");
  const read = async (file?: File) => {
    setRows(undefined); setProblem(""); if (!file) return;
    try {
      const { headers, rows } = await readSheet(file), at = (r: string[], k: Parameters<typeof column>[1], n: number) => { const c = column(headers, k); return c < 0 ? "" : (r[c] ?? "").slice(0, n); };
      if (column(headers, "code") < 0 || column(headers, "name") < 0) { setProblem("The first row must contain the columns Code and Name. Download the template to see the format."); return; }
      const seen = new Map(rows.map((r) => ({ code: at(r, "code", 40), full_name: at(r, "name", 120), group_name: at(r, "group", 60) || null, phone: at(r, "phone", 30) || null, lcd_name: /^[ -~]{1,16}$/.test(at(r, "lcd", 16)) ? at(r, "lcd", 16) : null })).filter((r) => r.code && r.full_name).map((r) => [r.code, r]));
      if (!seen.size) setProblem("No rows with a code and a name were found."); else setRows([...seen.values()]);
    } catch { setProblem("The file could not be read. Use Excel or CSV, smaller than 5 MB."); }
  };
  const save = async () => { if (await run(async () => {
    const ids: string[] = [];
    for (let i = 0; i < rows!.length; i += 200) ids.push(...((await must(db.from("students").upsert(rows!.slice(i, i + 200), { onConflict: "owner_id,code" }).select("id"))) as { id: string }[]).map((x) => x.id));
    if (course) { const { error } = await db.from("enrollments").upsert(ids.map((student_id) => ({ course_id: course, student_id })), { onConflict: "course_id,student_id", ignoreDuplicates: true }); if (error) throw error; }
  }, `Saved: ${rows!.length} students`)) close(true); };
  return <Modal title="Upload students from a file" onClose={() => close()}>
    <div className="row between"><p className="small">Columns: Code, Name, Group, Phone, LCD name. Students whose code already exists are updated.</p><button className="btn small" onClick={() => exportSheet("Students template", [{ name: "Students", rows: [{ "Code": "1001", "Name": "Student name", "Group": "A", "Phone": "", "LCD name": "Student Name" }] }], "xlsx")}>Download template</button></div>
    <Field label="Excel or CSV file"><input type="file" accept=".xlsx,.xls,.csv" onChange={(e) => read(e.target.files?.[0])} /></Field>
    {problem && <p className="note bad">{problem}</p>}
    {rows && <><div className="scroll" style={{ maxHeight: 220, overflowY: "auto" }}><table><thead><tr><th>Code</th><th>Name</th><th>Group</th></tr></thead><tbody>{rows.slice(0, 50).map((r) => <tr key={r.code}><td>{r.code}</td><td>{r.full_name}</td><td>{r.group_name}</td></tr>)}</tbody></table></div>
      {data.courses.length > 0 && <Field label="Add them to a subject"><select value={course} onChange={(e) => setCourse(e.target.value)}><option value="">No subject for now</option>{data.courses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>}
      <button className="btn primary" disabled={busy} onClick={save}>Save {rows.length} students</button></>}
  </Modal>;
}

export default function Students() {
  const { data: d, error, reload } = useData(load, [], 15_000);
  const { busy, run } = useAction();
  const [edit, setEdit] = useState<Partial<Student>>();
  const [finger, setFinger] = useState<Student>();
  const [del, setDel] = useState<Student>();
  const [imp, setImp] = useState(false);
  const [q, setQ] = useState(""), [group, setGroup] = useState("");
  if (!d) return <Loading error={error} />;
  const groups = [...new Set(d.students.map((s) => s.group_name).filter(Boolean))] as string[];
  const linked = new Map<string, number[]>(); d.fingers.forEach((f) => linked.set(f.student_id, [...(linked.get(f.student_id) ?? []), f.finger_id]));
  const shown = d.students.filter((s) => (!group || s.group_name === group) && `${s.full_name} ${s.code} ${s.lcd_name ?? ""}`.toLowerCase().includes(q.toLowerCase()));
  const save = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const f = new FormData(e.currentTarget), v = (k: string) => String(f.get(k) ?? "").trim() || null, courses = f.getAll("course").map(String);
    const row = { full_name: v("full_name"), code: v("code"), group_name: v("group_name"), phone: v("phone"), lcd_name: v("lcd_name") };
    if (await run(async () => {
      const s = await must(edit!.id ? db.from("students").update(row).eq("id", edit!.id).select("*").single() : db.from("students").insert(row).select("*").single()) as Student;
      if (courses.length) { const { error } = await db.from("enrollments").insert(courses.map((course_id) => ({ course_id, student_id: s.id }))); if (error) { await reload(); throw error; } }
      await reload(); if (!edit!.id) setFinger(s);
    }, "Student saved")) setEdit(undefined);
  };
  return <div className="stack wide">
    <div className="row between"><h1>Students and fingerprints</h1><div className="row"><button className="btn" onClick={() => setImp(true)}>Upload Excel file</button><button className="btn primary" onClick={() => setEdit({})}>Add student</button></div></div>
    {error && <p className="note bad">{error}</p>}
    <section className="panel stack">
      {!d.students.length ? <Empty text="Add students one by one, or upload them all from an Excel file." /> : <>
        <div className="row"><input className="grow" placeholder="Search by name or code" aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: "auto" }} />{groups.length > 0 && <select aria-label="Group" value={group} onChange={(e) => setGroup(e.target.value)} style={{ width: 180 }}><option value="">All groups</option>{groups.map((g) => <option key={g}>{g}</option>)}</select>}<span className="muted small">{shown.length} students, {shown.filter((s) => linked.has(s.id)).length} with a fingerprint</span></div>
        <div className="scroll"><table><thead><tr><th>Student</th><th>Group</th><th>Subjects</th><th>Fingerprint</th><th /></tr></thead><tbody>{shown.map((s) => <tr key={s.id}><td><b>{s.full_name}</b><div className="small muted">{s.code}</div></td><td>{s.group_name ?? "—"}</td><td className="small">{d.enr.filter((e) => e.student_id === s.id).map((e) => d.courses.find((c) => c.id === e.course_id)?.name).filter(Boolean).join(", ") || "—"}</td><td><span className={`pill ${linked.has(s.id) ? "on" : ""}`}>{linked.get(s.id)?.join(", ") ?? "Not enrolled"}</span></td><td><div className="row"><button className={`btn small ${linked.has(s.id) ? "" : "primary"}`} onClick={() => setFinger(s)}>Fingerprint</button><button className="btn small" onClick={() => setEdit(s)}>Edit</button><button className="btn small danger" onClick={() => setDel(s)}>Delete</button></div></td></tr>)}</tbody></table></div></>}
    </section>
    {edit && <Modal title={edit.id ? "Edit student" : "New student"} onClose={() => setEdit(undefined)}><form className="form" onSubmit={save}>
      <Field label="Student name" all><input name="full_name" required maxLength={120} defaultValue={edit.full_name} /></Field>
      <Field label="Student code"><input name="code" required maxLength={40} defaultValue={edit.code} /></Field>
      <Field label="Group"><input name="group_name" maxLength={60} defaultValue={edit.group_name ?? ""} list="g" /></Field><datalist id="g">{groups.map((g) => <option key={g} value={g} />)}</datalist>
      <Field label="Name on the reader screen" hint="In English letters, up to 16"><input name="lcd_name" maxLength={16} pattern="[ -~]{1,16}" title="English letters and numbers only" dir="ltr" defaultValue={edit.lcd_name ?? ""} /></Field>
      <Field label="Phone"><input name="phone" type="tel" maxLength={30} dir="ltr" defaultValue={edit.phone ?? ""} /></Field>
      {!edit.id && d.courses.length > 0 && <div className="field all"><span>Subjects</span><div className="row">{d.courses.map((c) => <label className="check" key={c.id}><input type="checkbox" name="course" value={c.id} defaultChecked={d.courses.length === 1} />{c.name}</label>)}</div></div>}
      <button className="btn primary all" disabled={busy}>{edit.id ? "Save changes" : "Save, then enroll fingerprint"}</button></form></Modal>}
    {finger && <FingerModal key={finger.id} student={finger} data={d} reload={reload} close={() => setFinger(undefined)} />}
    {imp && <Import data={d} close={(saved) => { setImp(false); if (saved) reload(); }} />}
    {del && <Confirm title={`Delete ${del.full_name}`} text="The student's attendance, grades and fingerprint will be permanently deleted. This cannot be undone." action="Delete student" onClose={() => setDel(undefined)} onYes={async () => { await must(db.from("students").delete().eq("id", del.id).select("id").single()); await reload(); }} />}
  </div>;
}
