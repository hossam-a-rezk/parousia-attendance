"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { errorText, type Status } from "@/lib/db";
import { STATUS } from "@/lib/format";

const ToastCtx = createContext<(text: string, bad?: boolean) => void>(() => {});
export const useToast = () => useContext(ToastCtx);
export function Toaster({ children }: { children: ReactNode }) {
  const [t, set] = useState<{ text: string; bad?: boolean } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const show = useCallback((text: string, bad?: boolean) => { clearTimeout(timer.current); set({ text, bad }); timer.current = setTimeout(() => set(null), bad ? 7000 : 3500); }, []);
  return <ToastCtx.Provider value={show}>{children}<div aria-live="polite">{t && <div className={`toast ${t.bad ? "bad" : ""}`}>{t.text}</div>}</div></ToastCtx.Provider>;
}

/** Runs an action with a busy flag, a success message and a readable error. */
export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = useCallback(async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try { await fn(); if (done) toast(done); return true; }
    catch (e) { console.error(e); toast(errorText(e), true); return false; }
    finally { setBusy(false); }
  }, [toast]);
  return { busy, run };
}

export const Field = ({ label, hint, children, all }: { label: string; hint?: string; children: ReactNode; all?: boolean }) =>
  <label className={`field ${all ? "all" : ""}`}><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); }, []);
  return <dialog ref={ref} onClose={onClose} aria-label={title}><div className="dialog stack">
    <div className="row between"><h2>{title}</h2><button type="button" className="close" aria-label="Close" onClick={() => ref.current?.close()}>×</button></div>{children}
  </div></dialog>;
}

export function Confirm({ title, text, action, onYes, onClose }: { title: string; text: string; action: string; onYes: () => Promise<unknown>; onClose: () => void }) {
  const { busy, run } = useAction();
  return <Modal title={title} onClose={onClose}><p>{text}</p><div className="row"><button className="btn danger" disabled={busy} onClick={async () => { if (await run(onYes)) onClose(); }}>{action}</button><button className="btn" onClick={onClose}>Cancel</button></div></Modal>;
}

export const Pill = ({ status }: { status: Status }) => <span className={`pill ${status}`}>{STATUS[status]}</span>;
export const Lcd = ({ a, b, big }: { a: string; b: string; big?: boolean }) =>
  <div className="lcd-box"><div className={`lcd ${big ? "big" : ""}`} role="img" aria-label={`Reader screen: ${a} ${b}`}><div>{a.slice(0, 16).padEnd(16)}{"\n"}{b.slice(0, 16).padEnd(16)}</div></div></div>;
export const Loading = ({ error }: { error?: string }) => error ? <p className="note bad">{error}</p> : <p className="muted" role="status">Loading…</p>;
export const Empty = ({ text, children }: { text: string; children?: ReactNode }) => <div className="empty"><p className="muted">{text}</p>{children}</div>;

const ORDER: Status[] = ["present", "late", "absent"];
export const Legend = () => <div className="legend">{ORDER.map((s) => <Pill key={s} status={s} />)}</div>;

export function Bars({ rows, max, color = "var(--brand)" }: { rows: { label: string; value: number; text: string }[]; max?: number; color?: string }) {
  const top = max ?? Math.max(...rows.map((r) => r.value), 1e-9);
  return <div className="hbars">{rows.map((r, i) => <div className="hbar" key={i} tabIndex={0} data-tip={`${r.label}: ${r.text}`}><span>{r.label}</span><div className="track"><i style={{ width: `${(100 * r.value) / top}%`, background: color }} /></div><span className="small ltr">{r.text}</span></div>)}</div>;
}
export type Split = Record<Status, number>;
const tip = (c: Split) => ORDER.map((s) => `${STATUS[s]} ${c[s]}`).join(", ");
export function SplitBars({ rows }: { rows: ({ label: string } & Split)[] }) {
  return <div className="hbars">{rows.map((r, i) => { const t = r.present + r.late + r.absent; return <div className="hbar" key={i} tabIndex={0} data-tip={`${r.label}: ${tip(r)}`}><span>{r.label}</span><div className="track">{ORDER.map((s) => r[s] > 0 && <i key={s} style={{ width: `${(100 * r[s]) / t}%`, background: `var(--${s})` }} />)}</div><span className="small ltr">{t ? Math.round((100 * (r.present + r.late)) / t) : 0}%</span></div>; })}</div>;
}
export function Trend({ rows }: { rows: ({ label: string } & Split)[] }) {
  return <div style={{ width: `min(100%, ${Math.max(rows.length * 32, 120)}px)` }}><div className="trend">{rows.map((r, i) => { const t = r.present + r.late + r.absent || 1; return <div key={i} tabIndex={0} data-tip={`${r.label}: ${tip(r)}`}>{ORDER.map((s) => r[s] > 0 && <i key={s} style={{ height: `${(100 * r[s]) / t}%`, background: `var(--${s})` }} />)}</div>; })}</div>
    <div className="row between small muted"><span>{rows[0]?.label}</span>{rows.length > 1 && <span>{rows.at(-1)!.label}</span>}</div></div>;
}

/** Vertical columns on a 0 to 100% axis. A null value means there was no session. */
export function Columns({ rows, title, average, upright }: { rows: { label: string; value: number | null }[]; title: string; average?: number | null; upright?: boolean }) {
  const show = (v: number | null) => v == null ? "no session" : `${Math.round(v * 100)}%`;
  return <figure className={`columns ${upright ? "upright" : ""}`} aria-label={title}><div className="axis" aria-hidden>{[100, 75, 50, 25, 0].map((v) => <span key={v}>{v}%</span>)}</div>
    <div className="plot">{average != null && <div className="avg" style={{ bottom: `${average * 100}%` }} />}{rows.map((r, i) => <div className="col" key={i} tabIndex={0} data-tip={`${r.label}: ${show(r.value)}`}><b>{r.value == null ? "–" : Math.round(r.value * 100)}</b><i style={{ height: `${(r.value ?? 0) * 100}%` }} /></div>)}</div>
    <div className="labels">{rows.map((r, i) => <span key={i}>{r.label}</span>)}</div></figure>;
}
