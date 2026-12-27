"use client";
import { useEffect, useRef, useState } from "react";
import { useMe } from "@/components/session";
import { Confirm, Empty, Field, Lcd, Loading, Modal, useAction, useToast } from "@/components/ui";
import { useUsb } from "@/components/usb";
import { db, DEVICE_COLS, isOnline, must, useData, type Device } from "@/lib/db";
import { ago } from "@/lib/format";
import { configFile, Pico } from "@/lib/pico";
import { saveBlob } from "@/lib/sheet";

type Mode = "usb" | "wifi";
const FILES = ["lcd.py", "main.py"];
const source = async (f: string) => { const r = await fetch(`/firmware/${f}`); if (!r.ok) throw new Error("network"); return r.text(); };
const PROBLEM: [RegExp, string][] = [
  [/NO_MICROPYTHON|NO_RESPONSE/, "The board is not answering. Check that MicroPython is installed as in the previous step, close Thonny if it is open, then try again."],
  [/DISCONNECTED|lost|disconnected/i, "The USB cable was disconnected. Plug it directly into the computer and try again."],
  [/open|InvalidState/i, "Another program is using the port. Close Thonny or any program connected to the board, then try again."],
  [/network'|STA_IF|PICO:.*network/, "This board has no Wi-Fi, or its MicroPython version does not support it. Use the Pico 2 W version."],
];

function Wizard({ device, live, close }: { device: Device; live?: Device; close: () => void }) {
  const toast = useToast();
  const { run, busy } = useAction();
  const link = useUsb();
  const [mode, setMode] = useState<Mode>("usb");
  const [ready, setReady] = useState(false);
  const conn = useRef<{ pico: Pico; port: { close: () => Promise<void> } }>(undefined);
  const [step, setStep] = useState(1);
  const [nets, setNets] = useState<string[]>();
  const [ssid, setSsid] = useState(""), [other, setOther] = useState(false), [password, setPassword] = useState("");
  const [progress, setProgress] = useState<number>(), [working, setWorking] = useState(false), [problem, setProblem] = useState(""), [since, setSince] = useState<number>();
  const [canUsb, setCanUsb] = useState(true);
  useEffect(() => { const ok = "serial" in navigator; setCanUsb(ok); if (!ok) setMode("wifi"); return () => { release().then(link.start); }; }, []);
  const release = async () => { const c = conn.current; conn.current = undefined; if (c) { await c.pico.close().catch(() => {}); await c.port.close().catch(() => {}); } };
  const attempt = async (fn: () => Promise<void>) => {
    setWorking(true); setProblem("");
    try { await fn(); } catch (e) {
      await release(); setNets(undefined); setReady(false); setProgress(undefined);
      const m = String(e); if (/NotFoundError/.test(m)) return;
      console.error(e); setProblem(PROBLEM.find(([re]) => re.test(m))?.[1] ?? "Installation did not finish. Unplug the cable, plug it back in, then try again.");
    } finally { setWorking(false); }
  };
  const connect = () => attempt(async () => {
    await release();
    const port = await link.request();
    await link.stop();
    await port.open({ baudRate: 115200 });
    const pico = new Pico(port); conn.current = { pico, port };
    await pico.enter();
    setReady(true); if (mode === "usb") return;
    const found = await pico.networks(); setNets(found); setSsid(found[0] ?? ""); setOther(!found.length);
  });
  const token = async () => must(db.rpc("rotate_device_token", { p_device: device.id })) as Promise<string>;
  const config = async () => configFile({ ssid: mode === "usb" ? "" : ssid, password: mode === "usb" ? "" : password, usb: mode === "usb", url: location.origin, token: await token() });
  const install = () => attempt(async () => {
    const { pico } = conn.current!; setProgress(0);
    const files: [string, string][] = [...await Promise.all(FILES.map(async (f) => [f, await source(f)] as [string, string])), ["config.py", await config()]];
    const total = files.reduce((n, f) => n + f[1].length, 0); let done = 0;
    for (const [name, text] of files) { await pico.write(name, text, (p) => setProgress((done + p * text.length) / total)); done += text.length; }
    await pico.restart(); await release(); link.remember(mode === "usb"); setSince(Date.now()); setStep(4); if (mode === "usb") await link.start();
  });
  const download = () => run(async () => {
    const files = await Promise.all(FILES.map(async (f) => [f, await source(f)] as const));
    const cfg = await config();
    for (const [n, t] of [...files, ["config.py", cfg] as const]) { saveBlob(new Blob([t], { type: "text/x-python" }), n); await new Promise((r) => setTimeout(r, 400)); }
    setSince(Date.now()); setStep(4);
  }, "3 files downloaded");
  const online = !!since && !!live?.last_seen_at && Date.parse(live.last_seen_at) > since - 5000 && isOnline(live);
  const wifi = <><Field label="Wi-Fi network">{nets?.length && !other ? <select value={ssid} onChange={(e) => { if (e.target.value === "\0") { setOther(true); setSsid(""); } else setSsid(e.target.value); }}>{nets.map((n) => <option key={n}>{n}</option>)}<option value={"\0"}>Another network…</option></select> : <input value={ssid} maxLength={32} onChange={(e) => setSsid(e.target.value)} dir="auto" />}</Field>
    <Field label="Wi-Fi password" hint="Written straight to the reader. It is never sent to the website."><input type="password" value={password} maxLength={63} onChange={(e) => setPassword(e.target.value)} dir="ltr" autoComplete="off" /></Field></>;
  const Step = ({ n, title, children }: { n: number; title: string; children: React.ReactNode }) => <li className={step > n || (n === 4 && online) ? "done" : ""}><span className="dot">{step > n || (n === 4 && online) ? "✓" : n}</span><div className="stack tight"><div className="row between"><h3>{title}</h3>{step > n && n < 4 && <button className="btn small" onClick={() => setStep(n)}>View</button>}</div>{step === n && children}</div></li>;
  return <Modal title={`Connect ${device.name}`} onClose={close}><ol className="steps">
    {Step({ n: 1, title: "Connect the wires", children: <><p className="small">Disconnect power first. The names are the GP labels printed on the board.</p><div className="scroll"><table className="small"><thead><tr><th>Part</th><th>Pin</th><th>On the Pico 2 W</th></tr></thead><tbody>
      {[["LCD", "SDA", "GP2"], ["LCD", "SCL", "GP3"], ["LCD", "VCC", "VBUS (5V)"], ["AS608 sensor", "RX", "GP4"], ["AS608 sensor", "TX", "GP5"], ["AS608 sensor", "VCC", "3V3"], ["Both", "GND", "GND"]].map((r, i) => <tr key={i}><td>{r[0]}</td><td className="ltr">{r[1]}</td><td><b className="ltr">{r[2]}</b></td></tr>)}</tbody></table></div><p className="small muted">If your reader already works with these pins, change nothing.</p><button className="btn primary" onClick={() => setStep(2)}>Wires are ready</button></> })}
    {Step({ n: 2, title: "Install MicroPython on the board", children: <><p className="small">Skip this step if the board already runs a Python program.</p><ol className="small"><li>Download the latest uf2 file from the <a href="https://micropython.org/download/RPI_PICO2_W/" target="_blank" rel="noreferrer">Pico 2 W page</a>.</li><li>Hold the BOOTSEL button while plugging in the USB cable, then release it.</li><li>A new drive appears on the computer. Copy the file onto it.</li></ol><button className="btn primary" onClick={() => setStep(3)}>MicroPython is ready</button></> })}
    {Step({ n: 3, title: "Install the reader software", children: canUsb ? <>
      {!ready && <><div className="seg full"><button aria-pressed={mode === "usb"} onClick={() => setMode("usb")}>USB cable</button><button aria-pressed={mode === "wifi"} onClick={() => setMode("wifi")}>Wi-Fi</button></div><p className="small muted">{mode === "usb" ? "The reader stays plugged into the computer and sends attendance through this website while it is open. No Wi-Fi needed." : "The reader works on its own after installation and sends attendance over a 2.4GHz network."}</p></>}
      {!ready && <><p className="small">Plug the board into the computer with a USB cable, then pick it in the browser window. Windows shows it as USB Serial Device, Mac as Board in FS mode.</p><button className="btn primary" disabled={working} onClick={connect}>{working ? "Connecting to the board…" : "Connect to the board"}</button></>}
      {ready && mode === "wifi" && !nets && !problem && <p className="small" role="status">Looking for networks…</p>}
      {ready && (mode === "usb" || nets) && progress === undefined && <>{mode === "wifi" && wifi}<button className="btn primary" disabled={working || (mode === "wifi" && !ssid)} onClick={install}>Install software</button></>}
      {progress !== undefined && <><progress value={progress} max={1} aria-label="Installation progress" /><p className="small">Installing. Do not unplug the cable.</p></>}
      {problem && <p className="note bad small">{problem}</p>}
      {!ready && <details className="small"><summary>Install manually with Thonny</summary><div className="stack tight" style={{ paddingTop: 10 }}>{mode === "wifi" && wifi}<button className="btn" disabled={busy || (mode === "wifi" && !ssid)} onClick={download}>Download the three files</button><p>Save the files on the board with the same names, then restart it.</p></div></details>}
    </> : <><p className="note warn small">Direct installation and the USB connection work in Chrome or Edge on a computer. From this browser you can download the files and copy them with Thonny.</p>{wifi}<button className="btn primary" disabled={busy || !ssid} onClick={download}>Download the three files</button></> })}
    {Step({ n: 4, title: online ? "The reader is connected" : "Waiting for the reader", children: online ? <><Lcd a="System Ready" b="put your finger" />{live?.sensor_ok === false && <p className="note warn small">The reader is connected, but the fingerprint sensor is not answering. Check the GP4 and GP5 wires and the power.</p>}<p>{mode === "usb" && "Keep this website open during the session. "}Next: enroll fingerprints from the Students page.</p><button className="btn primary" onClick={() => { toast("The reader is ready"); close(); }}>Finish</button></> : mode === "usb" ? <><p role="status">Leave the cable plugged in. The reader connects in about half a minute.</p>{link.state !== "on" && <button className="btn primary" onClick={link.connect}>Connect over the cable</button>}<button className="btn small" onClick={() => { setProgress(undefined); setReady(false); setStep(3); }}>Install again</button></> : <><p role="status">The reader connects in about a minute. This page updates by itself.</p><p className="small muted">If the screen shows NO WIFI, check the network name and password. The board only works with 2.4GHz networks.</p><button className="btn small" onClick={() => { setProgress(undefined); setNets(undefined); setReady(false); setStep(3); }}>Change network and install again</button></> })}
  </ol></Modal>;
}

export default function Devices() {
  const me = useMe();
  const { data, error, reload } = useData(async () => await must(db.from("devices").select(DEVICE_COLS).order("created_at")) as Device[], [], 4000);
  const { busy, run } = useAction();
  const [adding, setAdding] = useState(false), [wizard, setWizard] = useState<Device>(), [del, setDel] = useState<Device>();
  return <div className="stack wide"><div className="row between"><h1>Fingerprint readers</h1><button className="btn primary" onClick={() => setAdding(true)}>Connect a new reader</button></div>
    {!data ? <Loading error={error} /> : !data.length ? <div className="panel"><Empty text="Connect a Pico 2 W with an AS608 sensor. Setup takes a few short steps in the browser, with no coding."><button className="btn primary" onClick={() => setAdding(true)}>Connect a new reader</button></Empty></div> :
      data.map((d) => { const on = isOnline(d), own = d.owner_id === me.id || me.role === "admin"; return <section className="panel stack" key={d.id}><div className="row between"><div><h2>{d.name}</h2><span className={`pill ${on ? (d.sensor_ok === false ? "late" : "on") : "absent"}`}>{on ? (d.sensor_ok === false ? "Connected, sensor not answering" : "Connected") : `Not connected, ${ago(d.last_seen_at)}`}</span></div>
        {own && <div className="row"><button className={`btn small ${d.last_seen_at ? "" : "primary"}`} onClick={() => setWizard(d)}>{d.last_seen_at ? "Change connection or reinstall" : "Finish connecting"}</button><button className="btn small danger" onClick={() => setDel(d)}>Delete</button></div>}</div>
        <p className="small muted">{d.used_slots.length} fingerprints stored on the sensor</p>
        {own && <label className="check small"><input type="checkbox" checked={d.shared} disabled={busy} onChange={(e) => { const shared = e.target.checked; run(async () => { await must(db.from("devices").update({ shared }).eq("id", d.id).select("id").single()); await reload(); }, "Saved"); }} />Used by other lecturers (shared reader in a room)</label>}</section>; })}
    {adding && <Modal title="New reader" onClose={() => setAdding(false)}><form className="stack" onSubmit={(e) => { e.preventDefault(); const p_name = String(new FormData(e.currentTarget).get("name")); run(async () => { const r = await must(db.rpc("create_device", { p_name })) as { id: string }; const d = await must(db.from("devices").select(DEVICE_COLS).eq("id", r.id).single()) as Device; await reload(); setAdding(false); setWizard(d); }); }}><Field label="Reader name" hint="Such as its location, so it is easy to recognise"><input name="name" required maxLength={60} placeholder="Hall 1" /></Field><button className="btn primary" disabled={busy}>Continue</button></form></Modal>}
    {wizard && <Wizard device={wizard} live={data?.find((d) => d.id === wizard.id)} close={() => { setWizard(undefined); reload(); }} />}
    {del && <Confirm title={`Delete ${del.name}`} text="The reader stops sending attendance and its fingerprint links are removed. Past attendance is kept." action="Delete reader" onClose={() => setDel(undefined)} onYes={async () => { await must(db.from("devices").delete().eq("id", del.id).select("id").single()); await reload(); }} />}
  </div>;
}
