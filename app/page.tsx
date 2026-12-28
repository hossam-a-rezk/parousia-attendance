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
    <div style={{ textAlign: "center" }}><h1>Parousia</h1><p className="muted">Fingerprint attendance for lectures</p></div>
    <div className="panel stack">
      <div className="seg full"><button aria-pressed={mode === "in"} onClick={() => setMode("in")}>Sign in</button><button aria-pressed={mode === "new"} onClick={() => setMode("new")}>Request account</button></div>
      {mode === "new" && sent ? <p className="note">Your request was sent to the administrator. Once approved, sign in with the same email and password.</p> :
        <form className="stack" onSubmit={submit}>
          {mode === "new" && <Field label="Full name"><input name="name" required maxLength={120} autoComplete="name" /></Field>}
          <Field label="Email"><input name="email" type="email" required autoComplete="email" dir="ltr" /></Field>
          <Field label="Password" hint={mode === "new" ? "At least 8 characters" : undefined}><input name="password" type="password" required minLength={mode === "new" ? 8 : undefined} maxLength={72} autoComplete={mode === "new" ? "new-password" : "current-password"} dir="ltr" /></Field>
          <button className="btn primary full" disabled={busy}>{mode === "new" ? "Send request" : "Sign in"}</button>
          <p className="small muted">{mode === "new" ? "Lecturer accounts work after an administrator approves them." : "Forgot your password? Ask the administrator to set a new one."}</p>
        </form>}
    </div>
  </div></main>;
}
