"use client";
import { useEffect, useMemo, useState } from "react";
import { StudentPrediction } from "@/components/student-prediction";
import { Bars, Empty, Field, Loading } from "@/components/ui";
import { absenceRisk, correlation, gradeForecast, groupBy, mean, summarize } from "@/lib/analysis";
import { useData } from "@/lib/db";
import { DAYS, num, pct, today, WEEK } from "@/lib/format";
import { riskText } from "@/lib/predict";
import { build, loadCourses, loadReport, type ReportData } from "@/lib/report";
import { riskModel, type RiskResult } from "@/lib/risk";
import { exportSheet } from "@/lib/sheet";

function analyse(d: ReportData) {
  const r = build(d), now = new Date(today() + "T00:00Z");
  const next = (id: string) => {
    const g = d.students.find((s) => s.id === id)?.group_name;
    const days = d.lectures.filter((l) => !l.group_name || l.group_name === g).flatMap((l) => l.weekdays);
    for (let i = 1; i <= 7; i++) { const w = (now.getUTCDay() + i) % 7; if (days.includes(w)) return w; }
    return -1;
  };
  const risk = absenceRisk(r.obs, r.rows.map((x) => x.student.id), next);
  const forecast = gradeForecast(r.rows.filter((x) => x.total >= 3).map((x) => ({ student: x.student.id, x: [x.absentRate!, x.lateRate!], grade: x.grade })));
  const both = r.rows.filter((x) => x.total >= 3 && x.grade != null), corr = both.length >= 8 ? correlation(both.map((x) => x.rate!), both.map((x) => x.grade!)) : null;
  const days = [...groupBy(r.obs, (o) => String(o.weekday))].map(([w, o]) => ({ w: +w, n: new Set(o.map((x) => x.at)).size, ...summarize(o) })).sort((a, b) => WEEK.indexOf(a.w) - WEEK.indexOf(b.w));
  const lines: string[] = [];
  if (r.total.total) lines.push(`Attendance is ${pct(r.total.rate)} over ${r.trend.length} sessions, with ${pct(r.total.lateRate)} arriving late.`);
  if (r.trend.length >= 6) { const k = Math.min(4, Math.floor(r.trend.length / 2)), a = mean(r.trend.slice(-k).map((t) => t.rate!))!, b = mean(r.trend.slice(0, -k).map((t) => t.rate!))!; if (Math.abs(a - b) >= 0.05) lines.push(`${a > b ? "Attendance is improving" : "Attendance is falling"}: ${pct(a)} in the last ${k} sessions, against ${pct(b)} before that.`); else lines.push(`Attendance is steady over the last ${k} sessions (${pct(a)}).`); }
  const cmp = days.filter((x) => x.n >= 2); if (cmp.length >= 2) { const s = [...cmp].sort((a, b) => b.absentRate! - a.absentRate!); if (s[0].absentRate! - s.at(-1)!.absentRate! >= 0.1) lines.push(`Absence is highest on ${DAYS[s[0].w]} (${pct(s[0].absentRate)}) and lowest on ${DAYS[s.at(-1)!.w]} (${pct(s.at(-1)!.absentRate)}).`); }
  const streaks = r.rows.map((x) => { let n = 0; for (const o of [...x.obs].sort((a, b) => b.at - a.at)) { if (o.status !== "absent") break; n++; } return { name: x.student.full_name, n }; }).filter((x) => x.n >= 2).sort((a, b) => b.n - a.n);
  if (streaks.length) lines.push(`Missed sessions in a row, worth a follow-up: ${streaks.slice(0, 5).map((s) => `${s.name} (${s.n} sessions)`).join(", ")}.`);
  if (corr != null && Math.abs(corr) >= 0.3) lines.push(corr > 0 ? `Students who attend more have higher grades in this subject (correlation ${num(corr, 2)}). This is a correlation, not proof of a cause.` : `Attendance does not seem to raise grades in this subject (correlation ${num(corr, 2)}).`);
  const rows = r.rows.map((x) => ({ ...x, p: risk.probability.get(x.student.id) ?? 0, expected: forecast.grade.get(x.student.id) ?? null })).sort((a, b) => b.p - a.p);
  return { r, risk, forecast, days, lines, rows };
}

/** Only two numbers per student are sent. Absence needs 3 finished sessions before it says anything. */
async function failRisks(rows: ReturnType<typeof analyse>["rows"]): Promise<Map<string, RiskResult>> {
  const r = await fetch("/api/insights/risk", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ students: rows.map((x) => ({ grade: x.grade, absence: x.total >= 3 ? x.absentRate : null })) }) });
  if (!r.ok) throw new Error("fetch " + r.status);
  const { results } = await r.json() as { results: RiskResult[] };
  return new Map(rows.map((x, i) => [x.student.id, results[i]]));
}

const level = (p: number) => p >= 0.5 ? ["absent", "High"] : p >= 0.25 ? ["late", "Medium"] : ["present", "Low"];
const risk = (r?: RiskResult) => r ? <span className={`pill ${level(r.risk)[0]}`}>{level(r.risk)[1]}, {riskText(r.risk)}<span className="muted">from {r.from === "grade" ? "grades" : "absences"}</span></span> : <span className="muted">Not enough data</span>;

export default function Insights() {
  const courses = useData(loadCourses, []);
  const [course, setCourse] = useState("");
  useEffect(() => { if (!course && courses.data?.length) setCourse(courses.data[0].id); }, [courses.data, course]);
  const { data, error } = useData(async () => course ? loadReport(course) : null, [course]);
  const a = useMemo(() => data ? analyse(data) : null, [data]);
  const fail = useData(async () => a ? failRisks(a.rows) : null, [a]);
  if (!courses.data) return <Loading error={courses.error} />;
  const name = courses.data.find((c) => c.id === course)?.name ?? "";
  const table = () => a!.rows.map((x) => ({ "Code": x.student.code, "Name": x.student.full_name, "Current absence %": x.absentRate == null ? null : Math.round(x.absentRate * 100), "Chance of missing next session %": Math.round(x.p * 100), "Fail risk %": fail.data?.get(x.student.id) ? Math.round(fail.data.get(x.student.id)!.risk * 100) : null, "Current grade %": x.grade == null ? null : +(x.grade * 100).toFixed(1), "Expected grade %": x.expected == null ? null : +(x.expected * 100).toFixed(1) }));
  return <div className="stack wide"><div className="row between"><h1>Insights</h1>{!!a && (!!a.r.total.total || a.r.grade != null) && <div className="row no-print"><button className="btn small" onClick={() => exportSheet(`Insights ${name}`, [{ name: "Predictions", rows: table() }, { name: "Summary", rows: a.lines.map((l) => ({ "Note": l })) }], "xlsx")}>Excel</button><button className="btn small" onClick={() => exportSheet(`Insights ${name}`, [{ name: "Predictions", rows: table() }], "csv")}>CSV</button><button className="btn small" onClick={() => print()}>PDF</button></div>}</div>
    <div className="form"><Field label="Subject"><select value={course} onChange={(e) => setCourse(e.target.value)}>{courses.data.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field></div>
    {!courses.data.length ? <div className="panel"><Empty text="Add a subject first to start the analysis." /></div> : !a ? <Loading error={error} /> : !a.r.total.total && a.r.grade == null ? <div className="panel"><Empty text="Insights start after the first session of this subject ends, or when you add grades." /></div> : <>
      {a.r.total.total > 0 && <div className="cols"><section className="panel stack"><h2>Automatic summary</h2><ul className="stack tight" style={{ margin: 0, paddingInlineStart: 20 }}>{a.lines.map((l) => <li key={l}>{l}</li>)}</ul></section>
        <section className="panel stack"><h2>Absence by day</h2><Bars max={1} color="var(--absent)" rows={a.days.map((x) => ({ label: DAYS[x.w], value: x.absentRate!, text: pct(x.absentRate) }))} /></section></div>}
      <StudentPrediction key={course} course={name} data={data!} rows={a.rows} expected={a.forecast.ok ? a.forecast.grade : null} />
      <section className="panel stack"><h2>All students</h2>
        <p className="small muted">Fail risk is the chance of finishing below the pass mark. It uses grades when the student has any, otherwise absences after 3 sessions.</p>
        {fail.error && <p className="note bad small">Fail risk could not be loaded. {fail.error}</p>}
        <p className="small muted">{a.risk.method === "model" ? `Absence chance comes from a model trained on this subject's own ${a.risk.samples} attendance records. Tested on the latest sessions, its error was lower than a fixed estimate by ${pct(1 - a.risk.error! / a.risk.baseError!)}.` : a.risk.reason === "few" ? `Too few records in this subject to train an absence model (${a.risk.samples} so far). The chance shown is each student's own absence rate. The model starts by itself as sessions add up.` : "The absence model was no better than each student's own absence rate, so the rate is shown."}</p>
        <p className="small muted">{a.forecast.ok ? `Expected grade is based on attendance and delay, with an average error of ${num(a.forecast.mae! * 100)} percentage points.` : a.forecast.reason === "few" ? "Expected grades need at least 8 students with grades and 3 recorded sessions each." : "Attendance alone does not explain grades in this subject, so no expected grade is shown."}</p>
        <div className="scroll"><table><thead><tr><th>Student</th><th>Fail risk</th><th>Absence so far</th><th>Chance of missing next</th><th>Current grade</th>{a.forecast.ok && <th>Expected grade</th>}</tr></thead><tbody>{a.rows.map((x) => { const [c, t] = level(x.p); return <tr key={x.student.id}><td>{x.student.full_name}</td><td>{risk(fail.data?.get(x.student.id))}</td><td className="n">{pct(x.absentRate)}</td><td><span className={`pill ${c}`}>{t}, {pct(x.p)}</span></td><td className="n">{pct(x.grade)}</td>{a.forecast.ok && <td className="n">{pct(x.expected)}</td>}</tr>; })}</tbody></table></div>
        <p className="small muted">Predictions help you follow up early. They are not enough on their own to make a decision about a student.</p></section>
      <section className="panel stack"><h2>About the fail-risk model</h2><div className="scroll"><table><thead><tr><th>Based on</th><th>Accuracy</th><th>Simple guess</th><th>At-risk students caught</th><th>Trained on</th></tr></thead><tbody>{([["Grades", riskModel.grade], ["Absences", riskModel.absence]] as const).map(([n, m]) => <tr key={n}><td><b>{n}</b></td><td className="n">{pct(m.metrics.accuracy)}</td><td className="n">{pct(m.metrics.majority_baseline)}</td><td className="n">{pct(m.metrics.recall)}</td><td><a href={m.dataset} target="_blank" rel="noreferrer">Kaggle dataset</a>, {m.train_students} students{m.synthetic ? " (computer-generated data)" : " (real school records)"}</td></tr>)}</tbody></table></div>
        <p className="small muted">Accuracy was measured on students kept out of training. The simple guess always gives the most common answer. Your own students may differ from these datasets.</p></section></>}
  </div>;
}
