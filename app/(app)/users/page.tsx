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
  if (me.role !== "admin") return <p className="note bad">This page is for administrators only.</p>;
  const set = (p: Profile, patch: Partial<Profile>, done: string) => run(async () => { await must(db.from("profiles").update(patch).eq("id", p.id).select("id").single()); await reload(); }, done);
  const pending = data?.filter((p) => p.status === "pending") ?? [], rest = data?.filter((p) => p.status !== "pending") ?? [];
  return <div className="stack wide"><h1>Lecturer accounts</h1>
    {!data ? <Loading error={error} /> : <>
      <section className="panel stack"><h2>Requests waiting for approval</h2>
        {pending.length ? <div className="scroll"><table><tbody>{pending.map((p) => <tr key={p.id}><td><b>{p.full_name}</b><div className="small muted ltr">{p.email}</div></td><td><div className="row"><button className="btn primary small" disabled={busy} onClick={() => set(p, { status: "active" }, "Account approved")}>Approve</button><button className="btn danger small" onClick={() => setReject(p)}>Reject</button></div></td></tr>)}</tbody></table></div>
          : <Empty text="No new requests. Lecturers request an account from the sign-in page, and it appears here." />}
      </section>
      <section className="panel stack"><h2>Accounts</h2><div className="scroll"><table><thead><tr><th>Name</th><th>Role</th><th>Status</th><th /></tr></thead><tbody>
        {rest.map((p) => <tr key={p.id}><td><b>{p.full_name}</b><div className="small muted ltr">{p.email}</div></td>
          <td>{p.id === me.id ? "Administrator" : <select aria-label={`Role of ${p.full_name}`} value={p.role} disabled={busy} style={{ width: 140 }} onChange={(e) => set(p, { role: e.target.value as Profile["role"] }, "Role changed")}><option value="lecturer">Lecturer</option><option value="admin">Administrator</option></select>}</td>
          <td><span className={`pill ${p.status === "active" ? "on" : "absent"}`}>{p.status === "active" ? "Active" : "Blocked"}</span></td>
          <td>{p.id !== me.id && <div className="row"><button className="btn small" onClick={() => setReset(p)}>New password</button><button className="btn small" disabled={busy} onClick={() => set(p, { status: p.status === "active" ? "blocked" : "active" }, p.status === "active" ? "Account blocked" : "Account activated")}>{p.status === "active" ? "Block" : "Activate"}</button></div>}</td></tr>)}
      </tbody></table></div></section></>}
    {reset && <Modal title={`New password: ${reset.full_name}`} onClose={() => setReset(undefined)}><form className="stack" onSubmit={async (e) => { e.preventDefault(); const password = new FormData(e.currentTarget).get("password"); if (await run(() => accounts({ action: "reset_password", user_id: reset.id, password }), "New password saved")) setReset(undefined); }}><Field label="New password" hint="Give it to the lecturer and ask them to change it after signing in."><input name="password" required minLength={8} maxLength={72} dir="ltr" autoComplete="off" /></Field><button className="btn primary" disabled={busy}>Save</button></form></Modal>}
    {reject && <Confirm title="Reject request" text={`The request from ${reject.full_name} will be permanently deleted. They can send a new one later.`} action="Reject request" onClose={() => setReject(undefined)} onYes={async () => { await accounts({ action: "reject", user_id: reject.id }); await reload(); }} />}
  </div>;
}
