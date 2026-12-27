import { groupBy, mean, summarize } from "./analysis";
import type { Adjustment, Dated, Plan } from "./attendance-grade";
import { all, attendanceFor, db, type Course, type Grade, type Lecture, type Session, type Student } from "./db";

export async function loadReport(courseId: string) {
  const [sessions, enr, grades, lectures, plans] = await Promise.all([
    all<Session>(() => db.from("sessions").select("*").eq("course_id", courseId).order("starts_at").order("id")),
    all<{ student_id: string; students: Student }>(() => db.from("enrollments").select("student_id,students(*)").eq("course_id", courseId).order("student_id")),
    all<Grade>(() => db.from("grades").select("*").eq("course_id", courseId).order("title").order("id")),
    all<Lecture>(() => db.from("lectures").select("*").eq("course_id", courseId).order("id")),
    all<Plan>(() => db.from("attendance_plans").select("*").eq("course_id", courseId).order("from_date", { ascending: false }).order("id")),
  ]);
  const [marks, adjustments] = await Promise.all([attendanceFor(sessions.map((s) => s.id)), plans.length ? all<Adjustment>(() => db.from("attendance_adjustments").select("plan_id,student_id,attended").in("plan_id", plans.map((p) => p.id)).order("plan_id").order("student_id")) : []]);
  return { sessions, students: enr.map((e) => e.students).sort((a, b) => a.full_name.localeCompare(b.full_name, "ar")), grades, lectures, marks, plans, adjustments };
}
export type ReportData = Awaited<ReturnType<typeof loadReport>>;
export const loadCourses = () => all<Course>(() => db.from("courses").select("*").order("name").order("id"));

const weekday = (date: string) => new Date(date + "T00:00Z").getUTCDay();

/** Joins attendance with its session, limited to the chosen students and dates. A lecture counts once it has ended. */
export function build(d: ReportData, opt: { group?: string; from?: string; to?: string } = {}) {
  const students = d.students.filter((s) => !opt.group || s.group_name === opt.group), ids = new Set(students.map((s) => s.id));
  const sessions = d.sessions.filter((s) => s.finalized && (!opt.from || s.session_date >= opt.from) && (!opt.to || s.session_date <= opt.to)), sm = new Map(sessions.map((s) => [s.id, s]));
  const obs: (Dated & { session: string })[] = [];
  for (const m of d.marks) { const s = sm.get(m.session_id); if (s && ids.has(m.student_id)) obs.push({ student: m.student_id, session: s.id, date: s.session_date, at: Date.parse(s.starts_at), weekday: weekday(s.session_date), status: m.status, delay: m.delay_min }); }
  const byStudent = groupBy(obs, (o) => o.student), gradesBy = groupBy(d.grades, (g) => g.student_id);
  const rows = students.map((s) => {
    const grades = gradesBy.get(s.id) ?? [], max = grades.reduce((n, g) => n + Number(g.max_score), 0);
    return { student: s, grades, grade: max ? grades.reduce((n, g) => n + Number(g.score), 0) / max : null, obs: byStudent.get(s.id) ?? [], ...summarize(byStudent.get(s.id) ?? []) };
  });
  const bySession = groupBy(obs, (o) => o.session);
  const trend = sessions.filter((s) => bySession.has(s.id)).map((s) => ({ session: s, ...summarize(bySession.get(s.id)!) }));
  return { rows, trend, obs, total: summarize(obs), grade: mean(rows.map((r) => r.grade).filter((g): g is number => g != null)) };
}
