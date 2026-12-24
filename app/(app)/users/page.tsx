"use client";
import { useState } from "react";
import { useMe } from "@/components/session";
import { Confirm, Empty, Field, Loading, Modal, useAction } from "@/components/ui";
import { accounts, all, db, must, useData, type Profile } from "@/lib/db";

export default function Users() {
  const me = useMe();
  const { data, error, reload } = useData(() => all<Profile>(() => db.from("profiles").select("*").order("created_at", { ascending: false }).order("id")), []);
  const { busy, run } = useAction();
  const [reset, setReset] = useState<Profile>();
  const [reject, setReject] = useState<Profile>();
  if (me.role !== "admin") return <p className="note bad">هذه الصفحة لمدير النظام فقط.</p>;
  const set = (p: Profile, patch: Partial<Profile>, done: string) => run(async () => { await must(db.from("profiles").update(patch).eq("id", p.id).select("id").single()); await reload(); }, done);
  const pending = data?.filter((p) => p.status === "pending") ?? [], rest = data?.filter((p) => p.status !== "pending") ?? [];
  return <div className="stack wide"><h1>حسابات المحاضرين</h1>
    {!data ? <Loading error={error} /> : <>
      <section className="panel stack"><h2>طلبات تنتظر الموافقة</h2>
        {pending.length ? <div className="scroll"><table><tbody>{pending.map((p) => <tr key={p.id}><td><b>{p.full_name}</b><div className="small muted ltr">{p.email}</div></td><td><div className="row"><button className="btn primary small" disabled={busy} onClick={() => set(p, { status: "active" }, "تمت الموافقة على الحساب")}>موافقة</button><button className="btn danger small" onClick={() => setReject(p)}>رفض</button></div></td></tr>)}</tbody></table></div>
          : <Empty text="لا توجد طلبات جديدة. يطلب المحاضر حسابه من صفحة الدخول، ثم يظهر طلبه هنا." />}
      </section>
      <section className="panel stack"><h2>الحسابات</h2><div className="scroll"><table><thead><tr><th>الاسم</th><th>الصلاحية</th><th>الحالة</th><th /></tr></thead><tbody>
        {rest.map((p) => <tr key={p.id}><td><b>{p.full_name}</b><div className="small muted ltr">{p.email}</div></td>
          <td>{p.id === me.id ? "مدير النظام" : <select aria-label={`صلاحية ${p.full_name}`} value={p.role} disabled={busy} style={{ width: 140 }} onChange={(e) => set(p, { role: e.target.value as Profile["role"] }, "تم تغيير الصلاحية")}><option value="lecturer">محاضر</option><option value="admin">مدير النظام</option></select>}</td>
          <td><span className={`pill ${p.status === "active" ? "on" : "absent"}`}>{p.status === "active" ? "مفعّل" : "موقوف"}</span></td>
          <td>{p.id !== me.id && <div className="row"><button className="btn small" onClick={() => setReset(p)}>كلمة مرور جديدة</button><button className="btn small" disabled={busy} onClick={() => set(p, { status: p.status === "active" ? "blocked" : "active" }, p.status === "active" ? "تم إيقاف الحساب" : "تم تفعيل الحساب")}>{p.status === "active" ? "إيقاف" : "تفعيل"}</button></div>}</td></tr>)}
      </tbody></table></div></section></>}
    {reset && <Modal title={`كلمة مرور جديدة: ${reset.full_name}`} onClose={() => setReset(undefined)}><form className="stack" onSubmit={async (e) => { e.preventDefault(); const password = new FormData(e.currentTarget).get("password"); if (await run(() => accounts({ action: "reset_password", user_id: reset.id, password }), "تم حفظ كلمة المرور الجديدة")) setReset(undefined); }}><Field label="كلمة المرور الجديدة" hint="سلّمها للمحاضر واطلب منه تغييرها بعد الدخول."><input name="password" required minLength={8} maxLength={72} dir="ltr" autoComplete="off" /></Field><button className="btn primary" disabled={busy}>حفظ</button></form></Modal>}
    {reject && <Confirm title="رفض الطلب" text={`سيُحذف طلب ${reject.full_name} نهائيًا، ويمكنه إرسال طلب جديد لاحقًا.`} action="رفض الطلب" onClose={() => setReject(undefined)} onYes={async () => { await accounts({ action: "reject", user_id: reject.id }); await reload(); }} />}
  </div>;
}
