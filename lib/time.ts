import { clock } from "./format.ts";

export const minutes = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
export const fromMinutes = (n: number) => { const v = Math.max(0, Math.min(1439, n)); return `${String(Math.floor(v / 60)).padStart(2, "0")}:${String(v % 60).padStart(2, "0")}`; };

/** Reads "3", "3:30", "3 pm", "3:00 PM" or "15:00" as HH:MM. Without AM/PM, 1 to 7 means the afternoon. */
export function parseTime(s: string): string | null {
  const m = s.trim().toLowerCase().match(/^(\d{1,2})(?:[:.](\d{2}))?\s*(a|p)?\.?(?:m\.?)?$/);
  if (!m || (!m[3] && /m/.test(s.toLowerCase()))) return null;
  let h = +m[1]; const min = +(m[2] ?? 0);
  if (min > 59 || h > 23 || (m[3] && (h < 1 || h > 12))) return null;
  if (m[3]) h = (h % 12) + (m[3] === "p" ? 12 : 0); else if (h >= 1 && h <= 7) h += 12;
  return fromMinutes(h * 60 + min);
}
/** Reads "15", "15 min" or "15 minutes". */
export function parseDelay(s: string): number | null {
  const m = s.trim().match(/^(\d{1,3})\s*(?:m|min|mins|minute|minutes)?\.?$/i);
  return m ? +m[1] : null;
}
type Rules = { start_time: string; open_before_min: number; late_after_min: number; absent_after_min: number };
export const rules = (l: Rules) => { const at = (n: number) => clock(fromMinutes(minutes(l.start_time) + n)); return `Check-in opens ${at(-l.open_before_min)}, present until ${at(l.late_after_min)}, late until ${at(l.absent_after_min)}, then absent.`; };
