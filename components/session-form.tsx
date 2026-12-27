"use client";
import { useState } from "react";
import { Field, Modal, useAction } from "@/components/ui";
import { db, must, type Course, type Lecture } from "@/lib/db";
import { clock, DAYS, today, WEEK } from "@/lib/format";
import { fromMinutes, minutes, parseDelay, parseTime, rules } from "@/lib/time";

const Clock = () => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>;
const Hourglass = () => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M6 3h12M6 21h12M7 3v4l5 5 5-5V3M7 21v-4l5-5 5 5v4" /></svg>;
const same = (a: string | null | undefined, b: string) => (a ?? "").trim().toLowerCase() === b.trim().toLowerCase();

/** One form for a subject and its weekly session. An existing subject is reused, a new one is created. */
export function SessionForm({ course, lecture, courses, groups, close }: { course?: Course; lecture?: Lecture; courses: Course[]; groups: string[]; close: (saved?: boolean) => void }) {
  const { busy, run } = useAction();
  const s0 = lecture?.start_time.slice(0, 5);
  const [f, set] = useState({
    name: course?.name ?? "", code: course?.code ?? "", title: lecture?.title ?? "", days: lecture?.weekdays ?? [] as number[],
    time: s0 ? clock(s0) : "", official: s0 ? clock(fromMinutes(minutes(s0) + lecture!.late_after_min)) : "", delay: lecture ? `${lecture.absent_after_min - lecture.late_after_min} min` : "",
    end: lecture ? clock(lecture.end_time) : "", room: lecture?.room ?? "", group: lecture?.group_name ?? "", from: lecture?.from_date ?? today(), until: lecture?.until_date ?? "", open: lecture?.open_before_min ?? 15,
  });
  const [list, setList] = useState(!lecture), [tried, setTried] = useState(false), [more, setMore] = useState(false);
  const up = (p: Partial<typeof f>) => set((o) => ({ ...o, ...p }));

  const start = parseTime(f.time), official = parseTime(f.official), delay = parseDelay(f.delay);
  const end = f.end.trim() ? parseTime(f.end) : start && fromMinutes(minutes(start) + 120);
  const late = start && official ? minutes(official) - minutes(start) : null;
  const byCode = f.code.trim() ? courses.find((c) => same(c.code, f.code)) : undefined, byName = courses.find((c) => same(c.name, f.name) && (!f.code.trim() || !c.code || same(c.code, f.code)));
  const found = course ?? byCode ?? byName;
  const problems = {
    name: !f.name.trim() ? "Enter the subject name." : !course && byCode && !same(byCode.name, f.name) ? `Code ${f.code.trim()} already belongs to ${byCode.name}.` : "",
    title: f.title.trim() ? "" : "Enter the lecture title.",
    days: f.days.length ? "" : "Select a day.",
    time: start ? "" : "Enter a time such as 3:00 PM or 3.",
    official: !official ? "Enter a time such as 3:10 PM." : late !== null && late < 0 ? "This cannot be before the session time." : late !== null && late > 600 ? "This is too long after the session time." : "",
    delay: delay === null ? "Enter minutes, such as 15 min." : late !== null && late >= 0 && late + delay > 600 ? "Use a shorter delay." : "",
    end: !end ? (f.end.trim() || start) && "Enter a time such as 5:00 PM." : start && end <= start ? "The end must be after the session time." : "",
  };
  const ok = !Object.values(problems).some(Boolean);
  const err = (k: keyof typeof problems) => tried && problems[k] ? <small className="bad-text" role="alert">{problems[k]}</small> : null;
  const tidy = (k: "time" | "official" | "end") => { const t = parseTime(f[k]); if (t) up({ [k]: clock(t) }); };
  const choose = (d: number) => { up({ days: f.days.length > 1 ? [...new Set([d, ...f.days])] : [d] }); setList(false); };

  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setTried(true);
    if (problems.end) setMore(true);
    if (!ok) return;
    if (await run(async () => {
      const id = found?.id ?? (await must(db.from("courses").insert({ name: f.name.trim(), code: f.code.trim() || null }).select("id").single()) as { id: string }).id;
      const row = { course_id: id, title: f.title.trim(), weekdays: f.days, start_time: start!, end_time: end!, late_after_min: late!, absent_after_min: late! + delay!, open_before_min: f.open, room: f.room.trim() || null, group_name: f.group.trim() || null, from_date: f.from, until_date: f.until || null };
      await must(lecture ? db.from("lectures").update(row).eq("id", lecture.id).select("id").single() : db.from("lectures").insert(row).select("id").single());
    }, lecture ? "Session saved" : "Session added")) close(true);
  };
  const action = lecture ? "Save Session" : "Add Session";
  return <Modal title={lecture ? "Edit Session" : "Add Session"} onClose={() => close()}><form className="stack session" onSubmit={save} noValidate>
    <Field label="Subject Name"><input list="subjects" maxLength={120} placeholder="Computer Science" readOnly={!!course} value={f.name} onChange={(e) => { const c = courses.find((x) => x.name === e.target.value); up({ name: e.target.value, ...(c?.code ? { code: c.code } : {}) }); }} />{err("name")}</Field>
    <datalist id="subjects">{courses.map((c) => <option key={c.id} value={c.name} />)}</datalist>
    <Field label="Subject Code"><input maxLength={40} placeholder="CS101" readOnly={!!course} value={f.code} onChange={(e) => up({ code: e.target.value })} /></Field>
    <div><label className="title-box"><span>Lecture Title</span><input maxLength={120} value={f.title} onChange={(e) => up({ title: e.target.value })} /></label>{err("title")}</div>
    <div className="field"><span id="day-label">Day</span>
      <button type="button" className="pick" aria-expanded={list} aria-labelledby="day-label day-value" onClick={() => setList(!list)}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 9l7 7 7-7" /></svg><span id="day-value" className={f.days.length ? "" : "muted"}>{f.days.length ? WEEK.filter((d) => f.days.includes(d)).map((d) => DAYS[d]).join(", ") : "Select Day"}</span></button>{err("days")}</div>
    <div className="when">
      {list ? <div className="days" role="group" aria-labelledby="day-label">{WEEK.map((d) => <button type="button" key={d} aria-pressed={f.days.includes(d)} onClick={() => choose(d)}>{DAYS[d]}</button>)}</div>
        : <p className="note small">{start && late !== null && late >= 0 && delay !== null ? rules({ start_time: start, open_before_min: f.open, late_after_min: late, absent_after_min: late + delay }) : "Students who scan by the official time are present. During the delay range they are late, and after it absent."}</p>}
      <div className="stack tight">
        <Field label="Time / Hour"><span className="with-icon"><Clock /><input placeholder="Enter Time (e.g. 3:00 PM or 3)" value={f.time} onChange={(e) => up({ time: e.target.value })} onBlur={() => tidy("time")} /></span>{err("time")}</Field>
        <Field label="Official Attendance Time"><span className="with-icon"><Clock /><input placeholder="Enter Official Time (e.g. 3:00 PM or 3)" value={f.official} onChange={(e) => up({ official: e.target.value })} onBlur={() => tidy("official")} /></span>{err("official")}</Field>
        <Field label="Delay Range"><span className="with-icon"><Hourglass /><input placeholder="Enter Delay Range (e.g. 15 min)" value={f.delay} onChange={(e) => up({ delay: e.target.value })} onBlur={() => delay !== null && up({ delay: `${delay} min` })} /></span>{err("delay")}</Field>
      </div>
    </div>
    <details open={more} onToggle={(e) => setMore(e.currentTarget.open)}><summary>More options</summary><div className="form tight">
      <Field label="Ends"><input placeholder={end && !f.end ? clock(end) : "2 hours after the start"} value={f.end} onChange={(e) => up({ end: e.target.value })} onBlur={() => tidy("end")} />{err("end")}</Field>
      <Field label="Check-in opens before (min)"><input type="number" min={0} max={180} value={f.open} onChange={(e) => up({ open: Math.max(0, Math.min(180, Math.round(+e.target.value) || 0)) })} /></Field>
      <Field label="Room"><input maxLength={60} value={f.room} onChange={(e) => up({ room: e.target.value })} /></Field>
      <Field label="Group" hint="Empty means all students"><input list="groups" maxLength={60} value={f.group} onChange={(e) => up({ group: e.target.value })} /></Field>
      <Field label="From date"><input type="date" value={f.from} onChange={(e) => e.target.value && up({ from: e.target.value })} /></Field>
      <Field label="To date" hint="Optional"><input type="date" min={f.from} value={f.until} onChange={(e) => up({ until: e.target.value })} /></Field>
      <div className="field all"><span>Repeat on</span><div className="row">{WEEK.map((d) => <label className="check" key={d}><input type="checkbox" checked={f.days.includes(d)} onChange={(e) => up({ days: e.target.checked ? [...f.days, d] : f.days.filter((x) => x !== d) })} />{DAYS[d]}</label>)}</div></div>
    </div><datalist id="groups">{groups.map((g) => <option key={g} value={g} />)}</datalist></details>
    <button className="btn primary full" disabled={busy}>{action}</button>
  </form></Modal>;
}
