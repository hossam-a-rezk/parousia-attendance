"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Field, Lcd, useAction } from "@/components/ui";
import { accounts, db } from "@/lib/db";

export default function Login() {
  const router = useRouter();
  const { busy, run } = useAction();
  const [mode, setMode] = useState<"in" | "new">("in");
  const [sent, setSent] = useState(false);
  useEffect(() => { db.auth.getSession().then(({ data }) => { if (data.session) router.replace("/home"); }); }, [router]);

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    run(async () => {
      if (mode === "new") { await accounts({ action: "register", ...f }); setSent(true); return; }
      const { error } = await db.auth.signInWithPassword({ email: f.email.trim(), password: f.password });
      if (error) throw error;
      router.replace("/home");
    });
  };

  return <main className="gate"><div>
    <Lcd a={sent ? "REQUEST SENT" : "System Ready"} b={sent ? "WAIT APPROVAL" : "put your finger"} big />
    <div style={{ textAlign: "center" }}><h1>بصمة</h1><p className="muted">نظام الحضور بالبصمة للمحاضرات</p></div>
    <div className="panel stack">
      <div className="seg full"><button aria-pressed={mode === "in"} onClick={() => setMode("in")}>تسجيل الدخول</button><button aria-pressed={mode === "new"} onClick={() => setMode("new")}>طلب حساب</button></div>
      {mode === "new" && sent ? <p className="note">وصل طلبك إلى مدير النظام. بعد الموافقة سجّل الدخول بنفس البريد وكلمة المرور.</p> :
        <form className="stack" onSubmit={submit}>
          {mode === "new" && <Field label="الاسم بالكامل"><input name="name" required maxLength={120} autoComplete="name" /></Field>}
          <Field label="البريد الإلكتروني"><input name="email" type="email" required autoComplete="email" dir="ltr" /></Field>
          <Field label="كلمة المرور" hint={mode === "new" ? "8 أحرف على الأقل" : undefined}><input name="password" type="password" required minLength={mode === "new" ? 8 : undefined} maxLength={72} autoComplete={mode === "new" ? "new-password" : "current-password"} dir="ltr" /></Field>
          <button className="btn primary full" disabled={busy}>{mode === "new" ? "إرسال الطلب" : "دخول"}</button>
          <p className="small muted">{mode === "new" ? "حسابات المحاضرين تعمل بعد موافقة مدير النظام." : "نسيت كلمة المرور؟ اطلب من مدير النظام تعيين كلمة جديدة."}</p>
        </form>}
    </div>
  </div></main>;
}
