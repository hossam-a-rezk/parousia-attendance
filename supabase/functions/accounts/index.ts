// Account service: registration requests, first-time setup, and admin-only account actions.
import { createClient } from "npm:@supabase/supabase-js@2.121.0";

const secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ??
  JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}").default;
const db = createClient(Deno.env.get("SUPABASE_URL")!, secret, { auth: { persistSession: false } });

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const fail = (error: string, status = 400) => reply({ error }, status);

async function createUser(b: Record<string, unknown>) {
  const name = String(b.name ?? "").trim(), email = String(b.email ?? "").trim().toLowerCase(), password = String(b.password ?? "");
  if (!name || name.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "INVALID" };
  if (password.length < 8 || password.length > 72) return { error: "WEAK_PASSWORD" };
  // No email round-trip: an administrator approves each request by hand instead.
  const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: name } });
  if (error) return { error: error.code === "email_exists" ? "EMAIL_EXISTS" : error.code === "weak_password" ? "WEAK_PASSWORD" : "FAILED" };
  return { id: data.user.id };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return fail("METHOD", 405);
  const b = await req.json().catch(() => null);
  if (!b || typeof b !== "object") return fail("INVALID");

  if (b.action === "register") {
    const { count } = await db.from("profiles").select("id", { count: "exact", head: true }).eq("status", "pending");
    if ((count ?? 0) >= 100) return fail("TOO_MANY_PENDING", 429);
    const r = await createUser(b);
    return r.error ? fail(r.error) : reply({ ok: true });
  }

  if (b.action === "setup") {
    const { data: claimed, error } = await db.rpc("claim_setup", { p_code: String(b.code ?? "") });
    if (error) return fail("FAILED", 500);
    if (!claimed) return fail("BAD_CODE", 403);
    const r = await createUser(b);
    if (r.error) { await db.rpc("release_setup"); return fail(r.error); }
    const done = await db.rpc("finish_setup", { p_user: r.id });
    if (done.error) { await db.auth.admin.deleteUser(r.id!); await db.rpc("release_setup"); return fail("FAILED", 500); }
    return reply({ ok: true });
  }

  // Everything below needs an active administrator.
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer /, "");
  const { data: who } = await db.auth.getUser(jwt);
  if (!who?.user) return fail("FORBIDDEN", 403);
  const { data: me } = await db.from("profiles").select("role,status").eq("id", who.user.id).single();
  if (me?.role !== "admin" || me.status !== "active") return fail("FORBIDDEN", 403);
  const id = String(b.user_id ?? "");
  if (!id || id === who.user.id) return fail("INVALID");

  if (b.action === "reset_password") {
    const password = String(b.password ?? "");
    if (password.length < 8 || password.length > 72) return fail("WEAK_PASSWORD");
    const { error } = await db.auth.admin.updateUserById(id, { password });
    return error ? fail("FAILED") : reply({ ok: true });
  }
  if (b.action === "reject") {
    // Only never-approved requests can be deleted; approved accounts own data and are blocked instead.
    const { data: p } = await db.from("profiles").select("status").eq("id", id).single();
    if (p?.status !== "pending") return fail("INVALID");
    const { error } = await db.auth.admin.deleteUser(id);
    return error ? fail("FAILED") : reply({ ok: true });
  }
  return fail("INVALID");
});
