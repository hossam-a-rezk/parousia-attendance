"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { MeCtx } from "@/components/session";
import { UsbProvider, UsbStatus } from "@/components/usb";
import { Field, Lcd, Loading, Modal, useAction } from "@/components/ui";
import { db, errorText, type Profile } from "@/lib/db";

const NAV: [string, [string, string][]][] = [
  ["المتابعة", [["/home", "الرئيسية"], ["/attendance", "كشف الحضور"]]],
  ["الإدارة", [["/courses", "المواد والمحاضرات"], ["/students", "الطلاب والبصمات"], ["/grades", "الدرجات"]]],
  ["التقارير", [["/reports", "التقارير"], ["/insights", "التحليل والتوقعات"]]],
  ["النظام", [["/devices", "أجهزة البصمة"]]],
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

  if (!me) return <main className="gate"><div><Loading error={error} />{error && <button className="btn" onClick={load}>إعادة المحاولة</button>}</div></main>;
  if (me.status !== "active") return <main className="gate"><div>
    <Lcd a={me.status === "pending" ? "PLEASE WAIT" : "ACCESS DENIED"} b={me.status === "pending" ? "WAIT APPROVAL" : "ACCOUNT BLOCKED"} big />
    <div className="panel stack"><h2>{me.status === "pending" ? "طلبك قيد المراجعة" : "هذا الحساب موقوف"}</h2><p>{me.status === "pending" ? "يعمل حسابك فور موافقة مدير النظام." : "تواصل مع مدير النظام لإعادة تفعيله."}</p><div className="row"><button className="btn primary" onClick={load}>تحديث الحالة</button><button className="btn" onClick={out}>تسجيل الخروج</button></div></div>
  </div></main>;

  return <MeCtx.Provider value={me}><UsbProvider><div className="shell">
    <header className="top"><b>بصمة</b><button aria-expanded={open} onClick={() => setOpen(true)}>القائمة</button></header>
    {open && <button className="scrim" aria-label="إغلاق القائمة" onClick={() => setOpen(false)} />}
    <aside className={`side ${open ? "open" : ""}`}>
      <div className="brand">بصمة</div>
      <nav aria-label="القائمة الرئيسية">{NAV.map(([group, links]) => <div key={group}><span>{group}</span>
        {links.map(([href, label]) => <Link key={href} href={href} aria-current={path === href ? "page" : undefined}>{label}</Link>)}
        {group === "النظام" && me.role === "admin" && <Link href="/users" aria-current={path === "/users" ? "page" : undefined}>حسابات المحاضرين{pending > 0 && <b className="count">{pending}</b>}</Link>}
      </div>)}</nav>
      <UsbStatus />
      <div className="me"><b>{me.full_name}</b><div className="small">{me.role === "admin" ? "مدير النظام" : "محاضر"}</div><div className="row"><button onClick={() => setPass(true)}>كلمة المرور</button><button onClick={out}>خروج</button></div></div>
    </aside>
    <main className="main">{children}</main>
    {pass && <Modal title="تغيير كلمة المرور" onClose={() => setPass(false)}><form className="stack" onSubmit={async (e) => {
      e.preventDefault(); const password = String(new FormData(e.currentTarget).get("password"));
      if (await run(async () => { const { error } = await db.auth.updateUser({ password }); if (error) throw error; }, "تم تغيير كلمة المرور")) setPass(false);
    }}><Field label="كلمة المرور الجديدة" hint="8 أحرف على الأقل"><input name="password" type="password" minLength={8} maxLength={72} required autoComplete="new-password" dir="ltr" /></Field><button className="btn primary" disabled={busy}>حفظ كلمة المرور</button></form></Modal>}
  </div></UsbProvider></MeCtx.Provider>;
}
