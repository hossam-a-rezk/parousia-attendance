export type Cell = string | number | null;
export type Row = Record<string, Cell>;

const digits = (s: string) => s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660));
export const clean = (v: unknown) => digits(String(v ?? "")).replace(/\s+/g, " ").trim();

/** First sheet of an Excel or CSV file as text rows; the first row holds the headers. */
export async function readSheet(file: File): Promise<{ headers: string[]; rows: string[][] }> {
  if (file.size > 5_000_000) throw new Error("FILE_TOO_BIG");
  const X = await import("xlsx");
  const isCsv = /\.(csv|txt)$/i.test(file.name);
  const wb = isCsv ? X.read(await file.text(), { type: "string", raw: true }) : X.read(await file.arrayBuffer());
  const grid = X.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: "", raw: true });
  const [head = [], ...body] = grid.map((r) => r.map(clean));
  return { headers: head, rows: body.filter((r) => r.some(Boolean)) };
}

const NAMES = {
  code: /^(كود|الكود|كود الطالب|رقم الطالب|الرقم|رقم|code|id|student ?(id|code))$/i,
  name: /^(اسم|الاسم|اسم الطالب|name|student ?name|full ?name)$/i,
  group: /^(مجموعة|المجموعة|الفصل|group|section|class)$/i,
  phone: /^(موبايل|الموبايل|هاتف|الهاتف|تليفون|جوال|phone|mobile)$/i,
  lcd: /^(اسم الشاشة|الاسم بالإنجليزية|lcd|lcd ?name|english ?name)$/i,
};
export const column = (headers: string[], kind: keyof typeof NAMES) => headers.findIndex((h) => NAMES[kind].test(h));

/** Every column that is not a known student column is an assessment; "Midterm (30)" sets its maximum. */
export function parseGrades(headers: string[], rows: string[][]) {
  const code = column(headers, "code");
  if (code < 0) throw new Error("NO_CODE_COLUMN");
  const skip = new Set([code, column(headers, "name"), column(headers, "group"), column(headers, "phone"), column(headers, "lcd")]);
  const out: { code: string; title: string; score: number; max: number }[] = [], bad: string[] = [];
  headers.forEach((h, c) => {
    if (skip.has(c) || !h) return;
    const m = h.match(/^(.*?)\s*[(\/]\s*(\d+(?:\.\d+)?)\s*\)?$/);
    const title = (m?.[1] || h).slice(0, 80), max = m ? Number(m[2]) : 100;
    rows.forEach((r, i) => {
      if (!r[c]) return;
      const score = Number(r[c]);
      if (!r[code] || !Number.isFinite(score) || score < 0 || score > max) bad.push(`Row ${i + 2}, ${title}: ${r[c]}`);
      else out.push({ code: r[code], title, score, max });
    });
  });
  return { grades: out, bad };
}

export async function exportSheet(name: string, sheets: { name: string; rows: Row[] }[], type: "xlsx" | "csv") {
  const X = await import("xlsx");
  // Text that starts like a formula is neutralised so opening an export can never run one.
  const safe = (rows: Row[]) => rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === "string" && /^[=+\-@\t]/.test(v) && v !== "—" ? "'" + v : v])));
  let blob: Blob;
  if (type === "csv") blob = new Blob(["\uFEFF" + X.utils.sheet_to_csv(X.utils.json_to_sheet(safe(sheets[0].rows)))], { type: "text/csv;charset=utf-8" });
  else {
    const wb = X.utils.book_new();
    wb.Workbook = { Views: [{ RTL: false }] };
    for (const s of sheets) X.utils.book_append_sheet(wb, X.utils.json_to_sheet(safe(s.rows)), s.name.slice(0, 31));
    blob = new Blob([X.write(wb, { type: "array", bookType: "xlsx" })]);
  }
  saveBlob(blob, `${name}.${type}`);
}

export function saveBlob(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
