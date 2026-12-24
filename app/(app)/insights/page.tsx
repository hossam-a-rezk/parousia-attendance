"use client";
import { useEffect, useMemo, useState } from "react";
import { Bars, Empty, Field, Loading } from "@/components/ui";
import { absenceRisk, correlation, gradeForecast, groupBy, mean, summarize } from "@/lib/analysis";
import { useData } from "@/lib/db";
import { DAYS, num, pct, today, WEEK } from "@/lib/format";
import { build, loadCourses, loadReport, type ReportData } from "@/lib/report";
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
  if (r.total.total) lines.push(`نسبة الحضور ${pct(r.total.rate)} في ${r.trend.length} محاضرة، ونسبة التأخير ${pct(r.total.lateRate)}.`);
  if (r.trend.length >= 6) { const k = Math.min(4, Math.floor(r.trend.length / 2)), a = mean(r.trend.slice(-k).map((t) => t.rate!))!, b = mean(r.trend.slice(0, -k).map((t) => t.rate!))!; if (Math.abs(a - b) >= 0.05) lines.push(`${a > b ? "الحضور يتحسن" : "الحضور يتراجع"}: ${pct(a)} في آخر ${k} محاضرات مقابل ${pct(b)} قبلها.`); else lines.push(`الحضور مستقر في آخر ${k} محاضرات (${pct(a)}).`); }
  const cmp = days.filter((x) => x.n >= 2); if (cmp.length >= 2) { const s = [...cmp].sort((a, b) => b.absentRate! - a.absentRate!); if (s[0].absentRate! - s.at(-1)!.absentRate! >= 0.1) lines.push(`أعلى غياب يوم ${DAYS[s[0].w]} (${pct(s[0].absentRate)})، وأقله يوم ${DAYS[s.at(-1)!.w]} (${pct(s.at(-1)!.absentRate)}).`); }
  const streaks = r.rows.map((x) => { let n = 0; for (const o of [...x.obs].sort((a, b) => b.at - a.at)) { if (o.status !== "absent") break; n++; } return { name: x.student.full_name, n }; }).filter((x) => x.n >= 2).sort((a, b) => b.n - a.n);
  if (streaks.length) lines.push(`غياب متتالٍ يحتاج متابعة: ${streaks.slice(0, 5).map((s) => `${s.name} (${s.n} محاضرات)`).join("، ")}.`);
  if (corr != null && Math.abs(corr) >= 0.3) lines.push(corr > 0 ? `الطلاب الأكثر حضورًا درجاتهم أعلى في هذه المادة (ارتباط ${num(corr, 2)}). هذا ارتباط وليس دليلًا على السبب.` : `لا يظهر أن الحضور يرفع الدرجات في هذه المادة (ارتباط ${num(corr, 2)}).`);
  const rows = r.rows.map((x) => ({ ...x, p: risk.probability.get(x.student.id) ?? 0, expected: forecast.grade.get(x.student.id) ?? null })).sort((a, b) => b.p - a.p);
  return { r, risk, forecast, days, lines, rows };
}

const level = (p: number) => p >= 0.5 ? ["absent", "مرتفع"] : p >= 0.25 ? ["late", "متوسط"] : ["present", "منخفض"];

export default function Insights() {
  const courses = useData(loadCourses, []);
  const [course, setCourse] = useState("");
  useEffect(() => { if (!course && courses.data?.length) setCourse(courses.data[0].id); }, [courses.data, course]);
  const { data, error } = useData(async () => course ? loadReport(course) : null, [course]);
  const a = useMemo(() => data ? analyse(data) : null, [data]);
  if (!courses.data) return <Loading error={courses.error} />;
  const name = courses.data.find((c) => c.id === course)?.name ?? "";
  const table = () => a!.rows.map((x) => ({ "كود": x.student.code, "اسم": x.student.full_name, "نسبة الغياب الحالية %": x.absentRate == null ? null : Math.round(x.absentRate * 100), "احتمال غياب المحاضرة القادمة %": Math.round(x.p * 100), "الدرجة الحالية %": x.grade == null ? null : +(x.grade * 100).toFixed(1), "الدرجة المتوقعة %": x.expected == null ? null : +(x.expected * 100).toFixed(1) }));
  return <div className="stack wide"><div className="row between"><h1>التحليل والتوقعات</h1>{!!a?.r.total.total && <div className="row no-print"><button className="btn small" onClick={() => exportSheet(`تحليل ${name}`, [{ name: "التوقعات", rows: table() }, { name: "الملخص", rows: a.lines.map((l) => ({ "الملاحظة": l })) }], "xlsx")}>Excel</button><button className="btn small" onClick={() => exportSheet(`تحليل ${name}`, [{ name: "التوقعات", rows: table() }], "csv")}>CSV</button><button className="btn small" onClick={() => print()}>PDF</button></div>}</div>
    <div className="form"><Field label="المادة"><select value={course} onChange={(e) => setCourse(e.target.value)}>{courses.data.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field></div>
    {!courses.data.length ? <div className="panel"><Empty text="أضف مادة أولًا ليبدأ التحليل." /></div> : !a ? <Loading error={error} /> : !a.r.total.total ? <div className="panel"><Empty text="يبدأ التحليل بعد انتهاء أول محاضرة مسجلة في هذه المادة." /></div> : <>
      <div className="cols"><section className="panel stack"><h2>ملخص تلقائي</h2><ul className="stack tight" style={{ margin: 0, paddingInlineStart: 20 }}>{a.lines.map((l) => <li key={l}>{l}</li>)}</ul></section>
        <section className="panel stack"><h2>الغياب حسب اليوم</h2><Bars max={1} color="var(--absent)" rows={a.days.map((x) => ({ label: DAYS[x.w], value: x.absentRate!, text: pct(x.absentRate) }))} /></section></div>
      <section className="panel stack"><h2>توقعات الطلاب</h2>
        <p className="small muted">{a.risk.method === "model" ? `احتمال الغياب من نموذج تعلم آلي (انحدار لوجستي) تدرّب على ${a.risk.samples} سجل حضور. اختُبر على أحدث المحاضرات وكان خطؤه أقل من التقدير الثابت بنسبة ${pct(1 - a.risk.error! / a.risk.baseError!)}.` : a.risk.reason === "few" ? `البيانات قليلة لتدريب نموذج موثوق (${a.risk.samples} سجل). الاحتمال المعروض محسوب من معدل غياب كل طالب، ويبدأ النموذج تلقائيًا مع زيادة المحاضرات.` : "جرّبنا نموذج التعلم الآلي ولم يكن أدق من معدل غياب كل طالب، لذلك نعرض المعدل."}</p>
        <p className="small muted">{a.forecast.ok ? `الدرجة المتوقعة محسوبة من الحضور والتأخير، بمتوسط خطأ ${num(a.forecast.mae! * 100)} نقطة مئوية.` : a.forecast.reason === "few" ? "توقع الدرجات يحتاج درجات 8 طلاب على الأقل، لكل منهم 3 محاضرات مسجلة." : "الحضور وحده لا يفسر الدرجات في هذه المادة، لذلك لا نعرض درجة متوقعة."}</p>
        <div className="scroll"><table><thead><tr><th>الطالب</th><th>الغياب الحالي</th><th>احتمال الغياب القادم</th><th>الدرجة الحالية</th>{a.forecast.ok && <th>الدرجة المتوقعة</th>}</tr></thead><tbody>{a.rows.map((x) => { const [c, t] = level(x.p); return <tr key={x.student.id}><td>{x.student.full_name}</td><td className="n">{pct(x.absentRate)}</td><td><span className={`pill ${c}`}>{t}، {pct(x.p)}</span></td><td className="n">{pct(x.grade)}</td>{a.forecast.ok && <td className="n">{pct(x.expected)}</td>}</tr>; })}</tbody></table></div>
        <p className="small muted">التوقعات تساعد على المتابعة المبكرة، ولا تكفي وحدها لاتخاذ قرار بشأن أي طالب.</p></section></>}
  </div>;
}
