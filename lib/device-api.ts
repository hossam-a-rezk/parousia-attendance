import { createClient } from "@supabase/supabase-js";

// The fingerprint reader authenticates with its own token, which the database checks.
export async function deviceCall(req: Request, fn: string, args: (b: Record<string, unknown>) => Record<string, unknown> | null) {
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return Response.json({ ok: false, error: "BAD_JSON" }, { status: 400 });
  const bearer = req.headers.get("authorization")?.replace(/^Bearer /i, "");
  const token = bearer || body.token;
  const params = args(body);
  if (typeof token !== "string" || !params) return Response.json({ ok: false, error: "BAD_REQUEST" }, { status: 400 });
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_KEY!, { auth: { persistSession: false } });
  const { data, error } = await db.rpc(fn, { p_token: token, ...params });
  if (error) {
    console.error(fn, error.code, error.message);
    return Response.json({ ok: false, error: "SERVER" }, { status: 503 });
  }
  return Response.json(data, { status: data.error === "BAD_TOKEN" ? 401 : 200 });
}

export const int = (v: unknown, min: number, max: number) => {
  const n = typeof v === "string" && v.trim() ? Number(v) : v;
  return typeof n === "number" && Number.isInteger(n) && n >= min && n <= max ? n : null;
};
