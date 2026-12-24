"use client";
import { createClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useRef, useState } from "react";

export const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_KEY!);

export type Profile = { id: string; full_name: string; email: string; role: "admin" | "lecturer"; status: "pending" | "active" | "blocked"; created_at: string };
export type Course = { id: string; lecturer_id: string; name: string; code: string | null };
export type Student = { id: string; owner_id: string; full_name: string; lcd_name: string | null; code: string; group_name: string | null; phone: string | null };
export type Lecture = { id: string; course_id: string; title: string; room: string | null; group_name: string | null; weekdays: number[]; start_time: string; end_time: string; from_date: string; until_date: string | null; open_before_min: number; late_after_min: number; absent_after_min: number };
export type Session = { id: string; lecture_id: string | null; course_id: string; title: string; group_name: string | null; session_date: string; starts_at: string; ends_at: string; opens_at: string; late_at: string; absent_at: string; finalized: boolean };
export type Status = "present" | "late" | "absent";
export type Attendance = { id: string; session_id: string; student_id: string; status: Status; scanned_at: string | null; delay_min: number; source: "device" | "manual" | "auto" };
export type Device = { id: string; owner_id: string; name: string; shared: boolean; last_seen_at: string | null; sensor_ok: boolean | null; used_slots: number[]; created_at: string };
export type Finger = { device_id: string; finger_id: number; student_id: string };
export type Grade = { id: string; course_id: string; student_id: string; title: string; score: number; max_score: number };
export type Scan = { id: number; device_id: string; finger_id: number | null; student_id: string | null; result: string; line1: string; line2: string; created_at: string };

export const DEVICE_COLS = "id,owner_id,name,shared,last_seen_at,sensor_ok,used_slots,created_at";
export const isOnline = (d: Device) => !!d.last_seen_at && Date.now() - Date.parse(d.last_seen_at) < 60_000;

const messages: [RegExp, string][] = [
  [/students_owner_id_code_key/, "يوجد طالب مسجل بنفس الكود."],
  [/fingerprints_pkey/, "رقم البصمة هذا مرتبط بطالب آخر على نفس الجهاز."],
  [/fingerprints_device_id_student_id_key/, "هذا الطالب له بصمة مسجلة على هذا الجهاز بالفعل."],
  [/lectures_check\b|end_time/, "وقت نهاية المحاضرة يجب أن يكون بعد وقت بدايتها."],
  [/lectures_check1/, "حد الغياب يجب أن يكون بعد حد التأخير."],
  [/lectures_check2/, "تاريخ النهاية يجب أن يكون بعد تاريخ البداية."],
  [/lcd_name/, "اسم الشاشة يقبل حروفًا إنجليزية فقط، بحد أقصى 16 حرفًا."],
  [/grades_check|score/, "الدرجة يجب أن تكون بين صفر والدرجة النهائية."],
  [/SENSOR_FULL/, "ذاكرة الحساس ممتلئة. احذف بصمات غير مستخدمة ثم أعد المحاولة."],
  [/LAST_ADMIN/, "لا يمكن إزالة آخر مدير في النظام."],
  [/row-level security|FORBIDDEN|permission denied/, "ليست لديك صلاحية لهذا الإجراء."],
  [/EMAIL_EXISTS/, "هذا البريد مسجل بالفعل. سجّل الدخول بدلًا من ذلك."],
  [/WEAK_PASSWORD|password/i, "كلمة المرور ضعيفة. استخدم 8 أحرف على الأقل."],
  [/BAD_CODE/, "رابط الإعداد غير صحيح أو سبق استخدامه."],
  [/TOO_MANY_PENDING/, "يوجد عدد كبير من الطلبات المعلقة. تواصل مع مدير النظام."],
  [/Invalid login credentials/, "البريد أو كلمة المرور غير صحيحة."],
  [/fetch|network/i, "تعذر الاتصال بالخادم. تحقق من الإنترنت ثم أعد المحاولة."],
];
export function errorText(e: unknown): string {
  const raw = e && typeof e === "object" && "message" in e ? String(e.message) : String(e);
  return messages.find(([re]) => re.test(raw))?.[1] ?? "لم يتم الحفظ. راجع البيانات ثم أعد المحاولة.";
}

/** Unwraps a Supabase response, throwing on error. */
export async function must<T>(q: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<NonNullable<T>> {
  const { data, error } = await q;
  if (error) throw error;
  return data as NonNullable<T>;
}

type Page = { range: (a: number, b: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }> };
/** Reads every row; the API returns at most 1000 per request. Give the query a stable order. */
export async function all<T>(build: () => Page): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build().range(from, from + 999);
    if (error) throw error;
    out.push(...((data ?? []) as T[]));
    if ((data?.length ?? 0) < 1000) return out;
  }
}

/** Attendance for many sessions, split so the request URL stays short. */
export async function attendanceFor(sessionIds: string[]): Promise<Attendance[]> {
  const parts: string[][] = [];
  for (let i = 0; i < sessionIds.length; i += 80) parts.push(sessionIds.slice(i, i + 80));
  return (await Promise.all(parts.map((ids) => all<Attendance>(() => db.from("attendance").select("*").in("session_id", ids).order("id"))))).flat();
}

export async function accounts(body: Record<string, unknown>) {
  const { data, error } = await db.functions.invoke("accounts", { body });
  if (error) {
    const detail = await (error as { context?: Response }).context?.json?.().catch(() => null);
    throw new Error(detail?.error ?? error.message);
  }
  return data;
}

export function useData<T>(load: () => Promise<T>, deps: unknown[], every = 0) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState("");
  const fn = useRef(load); fn.current = load;
  const run = useRef(0);
  const reload = useCallback(async () => {
    const id = ++run.current;
    try { const d = await fn.current(); if (id === run.current) { setData(d); setError(""); } }
    catch (e) { if (id === run.current) setError(errorText(e)); }
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setData(undefined); reload(); }, deps);
  useEffect(() => {
    if (!every) return;
    const t = setInterval(() => { if (!document.hidden) reload(); }, every);
    return () => clearInterval(t);
  }, [every, reload]);
  return { data, error, reload };
}
