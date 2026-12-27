const loc = "en-US", timeZone = "Africa/Cairo";
export const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const WEEK = [0, 1, 2, 3, 4, 5, 6];
export const STATUS = { present: "Present", late: "Late", absent: "Absent" } as const;
export const time = (d: string | Date) => new Intl.DateTimeFormat(loc, { timeZone, hour: "numeric", minute: "2-digit" }).format(new Date(d));
export const day = (d: string) => new Intl.DateTimeFormat(loc, { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" }).format(new Date(d.slice(0, 10) + "T00:00Z"));
export const shortDay = (d: string) => new Intl.DateTimeFormat(loc, { timeZone: "UTC", day: "numeric", month: "numeric" }).format(new Date(d.slice(0, 10) + "T00:00Z"));
export const dateText = (d: string) => new Intl.DateTimeFormat(loc, { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }).format(new Date(d.slice(0, 10) + "T00:00Z"));
export const monthText = (d: string) => new Intl.DateTimeFormat(loc, { timeZone: "UTC", month: "short" }).format(new Date(d.slice(0, 10) + "T00:00Z"));
export const clock = (t: string) => new Intl.DateTimeFormat(loc, { timeZone: "UTC", hour: "numeric", minute: "2-digit" }).format(new Date(`2000-01-01T${t.slice(0, 5)}Z`));
export const today = () => new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date());
export const pct = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? "—" : `${Math.round(n * 100)}%`);
export const num = (n: number | null | undefined, digits = 1) => (n == null || !Number.isFinite(n) ? "—" : String(+n.toFixed(digits)));
export function ago(d: string | null) {
  if (!d) return "never connected";
  const s = Math.max(0, (Date.now() - Date.parse(d)) / 1000);
  const f = new Intl.RelativeTimeFormat(loc, { numeric: "auto" });
  return s < 60 ? "now" : s < 3600 ? f.format(-Math.floor(s / 60), "minute") : s < 86400 ? f.format(-Math.floor(s / 3600), "hour") : f.format(-Math.floor(s / 86400), "day");
}
