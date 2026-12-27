"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useToast } from "@/components/ui";
import { relay } from "@/lib/usb";

export type SerialPort = { open: (o: { baudRate: number }) => Promise<void>; close: () => Promise<void>; readable: ReadableStream<Uint8Array>; writable: WritableStream<Uint8Array> };
type Serial = EventTarget & { requestPort: () => Promise<SerialPort>; getPorts: () => Promise<SerialPort[]> };
const serial = () => (navigator as unknown as { serial?: Serial }).serial;
const KEY = "basma-usb";

/** off: nothing on the cable. waiting: port open, reader silent. on: reader is talking to the site. */
type State = "off" | "waiting" | "on";
type Usb = { state: State; request: () => Promise<SerialPort>; connect: () => Promise<void>; start: () => Promise<void>; stop: () => Promise<void>; remember: (on: boolean) => void };
const Ctx = createContext<Usb>(null as unknown as Usb);
export const useUsb = () => useContext(Ctx);

// Lives in the app layout, so moving between pages never interrupts the reader.
export function UsbProvider({ children }: { children: ReactNode }) {
  const toast = useToast();
  const [state, setState] = useState<State>("off");
  const run = useRef<{ abort: AbortController; ended: Promise<void> }>(undefined);
  const held = useRef(false); // the installer is using the port
  const heard = useRef(0);

  const stop = useCallback(async () => { held.current = true; const r = run.current; r?.abort.abort(); await r?.ended; }, []);
  const open = useCallback(async (port: SerialPort) => {
    if (run.current) return;
    const abort = new AbortController();
    let ended!: () => void;
    run.current = { abort, ended: new Promise<void>((r) => { ended = r; }) };
    try {
      await port.open({ baudRate: 115200 });
      localStorage.setItem(KEY, "1"); heard.current = 0; setState("waiting");
      await relay(port, { signal: abort.signal, onRequest: () => { heard.current = Date.now(); setState("on"); } });
    } finally { await port.close().catch(() => {}); run.current = undefined; setState("off"); ended(); }
  }, []);
  const start = useCallback(async () => {
    held.current = false;
    if (!serial() || !localStorage.getItem(KEY)) return;
    // After a restart the board takes a few seconds to reappear on the cable.
    for (let i = 0; i < 12 && !held.current && !run.current; i++) {
      const [port] = await serial()!.getPorts();
      if (port) { let opened = false; const t = setTimeout(() => { opened = true; }, 1000); await open(port).catch(() => {}); clearTimeout(t); if (opened) return; }
      await new Promise((r) => setTimeout(r, 1000));
    }
  }, [open]);
  const request = useCallback(() => serial()!.requestPort(), []);
  const remember = useCallback((on: boolean) => { if (on) localStorage.setItem(KEY, "1"); else localStorage.removeItem(KEY); }, []);
  const connect = useCallback(async () => {
    try { held.current = false; const port = await request(); if (!run.current) await open(port); }
    catch (e) { if (!/NotFoundError/.test(String(e))) toast("The port is in use by another window or program. Close Thonny and any other window of this site, then try again.", true); }
  }, [open, request, toast]);

  useEffect(() => {
    start();
    const plugged = () => { if (!held.current) start(); };
    serial()?.addEventListener("connect", plugged);
    const t = setInterval(() => { if (run.current && heard.current && Date.now() - heard.current > 40_000) setState("waiting"); }, 5000);
    return () => { serial()?.removeEventListener("connect", plugged); clearInterval(t); stop(); };
  }, [start, stop]);
  return <Ctx.Provider value={{ state, request, connect, start, stop, remember }}>{children}</Ctx.Provider>;
}

export function UsbStatus() {
  const { state, connect } = useUsb();
  const [show, setShow] = useState(false);
  useEffect(() => { setShow(!!serial() && !!localStorage.getItem(KEY)); }, [state]);
  if (!show) return null;
  return <div className="usb" role="status"><span className={`pill ${state === "on" ? "on" : state === "waiting" ? "late" : "absent"}`}>{state === "on" ? "Reader connected by cable" : state === "waiting" ? "Waiting for the reader" : "Cable not connected"}</span>{state === "off" && <button onClick={connect}>Connect</button>}</div>;
}
