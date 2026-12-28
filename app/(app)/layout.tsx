"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { MeCtx } from "@/components/session";
import { UsbProvider, UsbStatus } from "@/components/usb";
import { Field, Lcd, Loading, Modal, useAction } from "@/components/ui";
import { db, errorText, type Profile } from "@/lib/db";

const NAV: [string, [string, string][]][] = [
  ["Follow-up", [["/home", "Home"], ["/attendance", "Attendance"]]],
  ["Manage", [["/courses", "Subjects and sessions"], ["/students", "Students and fingerprints"], ["/grades", "Grades"]]],
  ["Reports", [["/reports", "Reports"], ["/insights", "Insights"]]],
  ["System", [["/devices", "Fingerprint readers"]]],
];

export default function Shell({ children }: { children: React.ReactNode }) {
  const router = useRouter(), path = usePathname();
  const [me, setMe] = useState<Profile>();
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const [pass, setPass] = useState(false);
  const [pending, setPending] = useState(0);
  const { busy, run } = useAction();

  const load = useCallback(async () => {
    const { data } = await db.auth.getSession();
    if (!data.session) { router.replace("/"); return; }
    const p = await db.from("profiles").select("*").eq("id", data.session.user.id).maybeSingle();
    if (p.error) { setError(errorText(p.error)); return; }
    if (!p.data) { await db.auth.signOut(); router.replace("/"); return; }
    setMe(p.data); setError("");
  }, [router]);
  useEffect(() => { load(); const { data } = db.auth.onAuthStateChange((e) => { if (e === "SIGNED_OUT") router.replace("/"); }); return () => data.subscription.unsubscribe(); }, [load, router]);
  useEffect(() => { setOpen(false); }, [path]);
  useEffect(() => { if (me?.role === "admin") db.from("profiles").select("id", { count: "exact", head: true }).eq("status", "pending").then(({ count }) => setPending(count ?? 0)); }, [me, path]);
  const out = () => db.auth.signOut();

  if (!me) return <main className="gate"><div><Loading error={error} />{error && <button className="btn" onClick={load}>Try again</button>}</div></main>;
  if (me.status !== "active") return <main className="gate"><div>
    <Lcd a={me.status === "pending" ? "PLEASE WAIT" : "ACCESS DENIED"} b={me.status === "pending" ? "WAIT APPROVAL" : "ACCOUNT BLOCKED"} big />
    <div className="panel stack"><h2>{me.status === "pending" ? "Your request is being reviewed" : "This account is blocked"}</h2><p>{me.status === "pending" ? "Your account works as soon as an administrator approves it." : "Contact the administrator to activate it again."}</p><div className="row"><button className="btn primary" onClick={load}>Check again</button><button className="btn" onClick={out}>Sign out</button></div></div>
  </div></main>;

  return <MeCtx.Provider value={me}><UsbProvider><div className="shell">
    <header className="top"><b>Parousia</b><button aria-expanded={open} onClick={() => setOpen(true)}>Menu</button></header>
    {open && <button className="scrim" aria-label="Close menu" onClick={() => setOpen(false)} />}
    <aside className={`side ${open ? "open" : ""}`}>
      <div className="brand">Parousia</div>
      <nav aria-label="Main menu">{NAV.map(([group, links]) => <div key={group}><span>{group}</span>
        {links.map(([href, label]) => <Link key={href} href={href} aria-current={path === href ? "page" : undefined}>{label}</Link>)}
        {group === "System" && me.role === "admin" && <Link href="/users" aria-current={path === "/users" ? "page" : undefined}>Lecturer accounts{pending > 0 && <b className="count">{pending}</b>}</Link>}
      </div>)}</nav>
      <UsbStatus />
      <div className="me"><b>{me.full_name}</b><div className="small">{me.role === "admin" ? "Administrator" : "Lecturer"}</div><div className="row"><button onClick={() => setPass(true)}>Password</button><button onClick={out}>Sign out</button></div></div>
    </aside>
    <main className="main">{children}</main>
    {pass && <Modal title="Change password" onClose={() => setPass(false)}><form className="stack" onSubmit={async (e) => {
      e.preventDefault(); const password = String(new FormData(e.currentTarget).get("password"));
      if (await run(async () => { const { error } = await db.auth.updateUser({ password }); if (error) throw error; }, "Password changed")) setPass(false);
    }}><Field label="New password" hint="At least 8 characters"><input name="password" type="password" minLength={8} maxLength={72} required autoComplete="new-password" dir="ltr" /></Field><button className="btn primary" disabled={busy}>Save password</button></form></Modal>}
  </div></UsbProvider></MeCtx.Provider>;
}
