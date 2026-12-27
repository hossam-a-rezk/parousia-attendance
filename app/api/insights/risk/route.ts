import { failRisk, type RiskInput } from "@/lib/risk";

const ratio = (v: unknown) => v === null || (typeof v === "number" && v >= 0 && v <= 1);
const valid = (s: unknown): s is RiskInput => !!s && typeof s === "object" && ratio((s as RiskInput).grade) && ratio((s as RiskInput).absence);

// Takes only two numbers per student: no names, codes or ids ever reach the model.
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const students: unknown = body?.students;
  if (!Array.isArray(students) || students.length > 2000 || !students.every(valid)) return Response.json({ error: "BAD_REQUEST" }, { status: 400 });
  return Response.json({ results: students.map(failRisk) });
}
