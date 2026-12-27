"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Field, Lcd, useAction } from "@/components/ui";
import { accounts, db } from "@/lib/db";

// Opened once from a private link: /setup#CODE creates the first administrator.
export default function Setup() {
  const router = useRouter();
  const { busy, run } = useAction();
  const [code, setCode] = useState("");
  useEffect(() => setCode(location.hash.slice(1)), []);
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    run(async () => {
      await accounts({ action: "setup", ...f });
      const { error } = await db.auth.signInWithPassword({ email: f.email.trim(), password: f.password });
      if (error) throw error;
      router.replace("/home");
    });
  };
  return <main className="gate"><div>
    <Lcd a="FIRST SETUP" b="CREATE ADMIN" big />
    <div style={{ textAlign: "center" }}><h1>Create the administrator account</h1><p className="muted">This is done only once. The administrator approves lecturer accounts.</p></div>
    <form className="panel stack" onSubmit={submit}>
      <Field label="Setup code"><input name="code" required value={code} onChange={(e) => setCode(e.target.value)} dir="ltr" autoComplete="off" /></Field>
      <Field label="Full name"><input name="name" required maxLength={120} autoComplete="name" /></Field>
      <Field label="Email"><input name="email" type="email" required autoComplete="email" dir="ltr" /></Field>
      <Field label="Password" hint="At least 8 characters"><input name="password" type="password" required minLength={8} maxLength={72} autoComplete="new-password" dir="ltr" /></Field>
      <button className="btn primary full" disabled={busy}>Create the administrator account</button>
    </form>
  </div></main>;
}
