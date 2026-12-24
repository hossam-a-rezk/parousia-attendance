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
  [/NO_MICROPYTHON|NO_RESPONSE/, "اللوحة لا ترد. تأكد أنك ثبّت MicroPython في الخطوة السابقة، وأغلق Thonny إن كان مفتوحًا، ثم أعد المحاولة."],
  [/DISCONNECTED|lost|disconnected/i, "انقطع كابل USB. وصّله مباشرة بالكمبيوتر ثم أعد المحاولة."],
  [/open|InvalidState/i, "المنفذ مستخدم في برنامج آخر. أغلق Thonny أو أي برنامج متصل باللوحة ثم أعد المحاولة."],
  [/network'|STA_IF|PICO:.*network/, "هذه اللوحة بلا واي فاي، أو ثُبتت عليها نسخة MicroPython لا تدعم الواي فاي. استخدم نسخة Pico 2 W."],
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
      console.error(e); setProblem(PROBLEM.find(([re]) => re.test(m))?.[1] ?? "لم يكتمل التثبيت. افصل الكابل وأعد توصيله ثم حاول مرة أخرى.");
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
  }, "تم تنزيل 3 ملفات");
  const online = !!since && !!live?.last_seen_at && Date.parse(live.last_seen_at) > since - 5000 && isOnline(live);
  const wifi = <><Field label="شبكة الواي فاي">{nets?.length && !other ? <select value={ssid} onChange={(e) => { if (e.target.value === "\0") { setOther(true); setSsid(""); } else setSsid(e.target.value); }}>{nets.map((n) => <option key={n}>{n}</option>)}<option value={"\0"}>شبكة أخرى…</option></select> : <input value={ssid} maxLength={32} onChange={(e) => setSsid(e.target.value)} dir="auto" />}</Field>
    <Field label="كلمة سر الشبكة" hint="تُكتب على الجهاز مباشرة ولا تُرسل إلى الموقع."><input type="password" value={password} maxLength={63} onChange={(e) => setPassword(e.target.value)} dir="ltr" autoComplete="off" /></Field></>;
  const Step = ({ n, title, children }: { n: number; title: string; children: React.ReactNode }) => <li className={step > n || (n === 4 && online) ? "done" : ""}><span className="dot">{step > n || (n === 4 && online) ? "✓" : n}</span><div className="stack tight"><div className="row between"><h3>{title}</h3>{step > n && n < 4 && <button className="btn small" onClick={() => setStep(n)}>عرض</button>}</div>{step === n && children}</div></li>;
  return <Modal title={`توصيل ${device.name}`} onClose={close}><ol className="steps">
    {Step({ n: 1, title: "وصّل الأسلاك", children: <><p className="small">افصل الكهرباء أولًا. الأرقام هي أسماء GP المطبوعة على اللوحة.</p><div className="scroll"><table className="small"><thead><tr><th>القطعة</th><th>الطرف</th><th>على Pico 2 W</th></tr></thead><tbody>
      {[["شاشة LCD", "SDA", "GP2"], ["شاشة LCD", "SCL", "GP3"], ["شاشة LCD", "VCC", "VBUS (5V)"], ["حساس AS608", "RX", "GP4"], ["حساس AS608", "TX", "GP5"], ["حساس AS608", "VCC", "3V3"], ["الاثنان", "GND", "GND"]].map((r, i) => <tr key={i}><td>{r[0]}</td><td className="ltr">{r[1]}</td><td><b className="ltr">{r[2]}</b></td></tr>)}</tbody></table></div><p className="small muted">إذا كان جهازك يعمل من قبل بنفس الأطراف فلا تغيّر شيئًا.</p><button className="btn primary" onClick={() => setStep(2)}>الأسلاك جاهزة</button></> })}
    {Step({ n: 2, title: "ثبّت MicroPython على اللوحة", children: <><p className="small">تخطَّ هذه الخطوة إذا كانت اللوحة تعمل ببرنامج بايثون من قبل.</p><ol className="small"><li>نزّل أحدث ملف uf2 من <a href="https://micropython.org/download/RPI_PICO2_W/" target="_blank" rel="noreferrer">صفحة Pico 2 W</a>.</li><li>اضغط زر BOOTSEL على اللوحة وأنت توصل كابل USB، ثم اتركه.</li><li>يظهر قرص جديد على الكمبيوتر. انسخ الملف إليه.</li></ol><button className="btn primary" onClick={() => setStep(3)}>MicroPython جاهز</button></> })}
    {Step({ n: 3, title: "ثبّت البرنامج على الجهاز", children: canUsb ? <>
      {!ready && <><div className="seg full"><button aria-pressed={mode === "usb"} onClick={() => setMode("usb")}>كابل USB</button><button aria-pressed={mode === "wifi"} onClick={() => setMode("wifi")}>واي فاي</button></div><p className="small muted">{mode === "usb" ? "يبقى الجهاز موصلًا بالكمبيوتر، ويرسل الحضور من خلال هذا الموقع وهو مفتوح. لا يحتاج الجهاز إلى واي فاي." : "يعمل الجهاز وحده بعد التثبيت، ويرسل الحضور عبر شبكة 2.4GHz."}</p></>}
      {!ready && <><p className="small">وصّل اللوحة بالكمبيوتر بكابل USB، ثم اختره من نافذة المتصفح. يظهر في ويندوز باسم USB Serial Device، وفي ماك باسم Board in FS mode.</p><button className="btn primary" disabled={working} onClick={connect}>{working ? "جارٍ الاتصال باللوحة…" : "الاتصال باللوحة"}</button></>}
      {ready && mode === "wifi" && !nets && !problem && <p className="small" role="status">جارٍ البحث عن الشبكات…</p>}
      {ready && (mode === "usb" || nets) && progress === undefined && <>{mode === "wifi" && wifi}<button className="btn primary" disabled={working || (mode === "wifi" && !ssid)} onClick={install}>تثبيت البرنامج</button></>}
      {progress !== undefined && <><progress value={progress} max={1} aria-label="تقدم التثبيت" /><p className="small">جارٍ التثبيت. لا تفصل الكابل.</p></>}
      {problem && <p className="note bad small">{problem}</p>}
      {!ready && <details className="small"><summary>التثبيت يدويًا باستخدام Thonny</summary><div className="stack tight" style={{ paddingTop: 10 }}>{mode === "wifi" && wifi}<button className="btn" disabled={busy || (mode === "wifi" && !ssid)} onClick={download}>تنزيل الملفات الثلاثة</button><p>احفظ الملفات على اللوحة بنفس أسمائها ثم أعد تشغيلها.</p></div></details>}
    </> : <><p className="note warn small">التثبيت المباشر والتوصيل بكابل USB يعملان من Chrome أو Edge على الكمبيوتر. من هذا المتصفح يمكنك تنزيل الملفات ونسخها ببرنامج Thonny.</p>{wifi}<button className="btn primary" disabled={busy || !ssid} onClick={download}>تنزيل الملفات الثلاثة</button></> })}
    {Step({ n: 4, title: online ? "الجهاز متصل بالموقع" : "انتظار اتصال الجهاز", children: online ? <><Lcd a="System Ready" b="put your finger" />{live?.sensor_ok === false && <p className="note warn small">الجهاز متصل، لكن حساس البصمة لا يستجيب. راجع أسلاك GP4 وGP5 والتغذية.</p>}<p>{mode === "usb" && "اترك هذا الموقع مفتوحًا أثناء المحاضرة. "}الخطوة التالية: سجّل بصمات الطلاب من صفحة الطلاب.</p><button className="btn primary" onClick={() => { toast("الجهاز جاهز"); close(); }}>إنهاء</button></> : mode === "usb" ? <><p role="status">اترك الكابل موصلًا. يتصل الجهاز خلال نصف دقيقة تقريبًا.</p>{link.state !== "on" && <button className="btn primary" onClick={link.connect}>توصيل عبر الكابل</button>}<button className="btn small" onClick={() => { setProgress(undefined); setReady(false); setStep(3); }}>إعادة التثبيت</button></> : <><p role="status">يتصل الجهاز خلال دقيقة تقريبًا، وتتحدث هذه الصفحة تلقائيًا.</p><p className="small muted">إذا ظهر NO WIFI على الشاشة فراجع اسم الشبكة وكلمة السر. اللوحة تعمل مع شبكات 2.4GHz فقط.</p><button className="btn small" onClick={() => { setProgress(undefined); setNets(undefined); setReady(false); setStep(3); }}>تغيير الشبكة وإعادة التثبيت</button></> })}
  </ol></Modal>;
}

export default function Devices() {
  const me = useMe();
  const { data, error, reload } = useData(async () => await must(db.from("devices").select(DEVICE_COLS).order("created_at")) as Device[], [], 4000);
  const { busy, run } = useAction();
  const [adding, setAdding] = useState(false), [wizard, setWizard] = useState<Device>(), [del, setDel] = useState<Device>();
  return <div className="stack wide"><div className="row between"><h1>أجهزة البصمة</h1><button className="btn primary" onClick={() => setAdding(true)}>توصيل جهاز جديد</button></div>
    {!data ? <Loading error={error} /> : !data.length ? <div className="panel"><Empty text="وصّل جهاز Pico 2 W مع حساس AS608. يستغرق الإعداد عدة خطوات قصيرة من المتصفح دون كتابة كود."><button className="btn primary" onClick={() => setAdding(true)}>توصيل جهاز جديد</button></Empty></div> :
      data.map((d) => { const on = isOnline(d), own = d.owner_id === me.id || me.role === "admin"; return <section className="panel stack" key={d.id}><div className="row between"><div><h2>{d.name}</h2><span className={`pill ${on ? (d.sensor_ok === false ? "late" : "on") : "absent"}`}>{on ? (d.sensor_ok === false ? "متصل، والحساس لا يستجيب" : "متصل") : `غير متصل، ${ago(d.last_seen_at)}`}</span></div>
        {own && <div className="row"><button className={`btn small ${d.last_seen_at ? "" : "primary"}`} onClick={() => setWizard(d)}>{d.last_seen_at ? "تغيير طريقة التوصيل أو إعادة التثبيت" : "إكمال التوصيل"}</button><button className="btn small danger" onClick={() => setDel(d)}>حذف</button></div>}</div>
        <p className="small muted">{d.used_slots.length} بصمة محفوظة على الحساس</p>
        {own && <label className="check small"><input type="checkbox" checked={d.shared} disabled={busy} onChange={(e) => { const shared = e.target.checked; run(async () => { await must(db.from("devices").update({ shared }).eq("id", d.id).select("id").single()); await reload(); }, "تم الحفظ"); }} />يستخدمه محاضرون آخرون (جهاز مشترك في القاعة)</label>}</section>; })}
    {adding && <Modal title="جهاز جديد" onClose={() => setAdding(false)}><form className="stack" onSubmit={(e) => { e.preventDefault(); const p_name = String(new FormData(e.currentTarget).get("name")); run(async () => { const r = await must(db.rpc("create_device", { p_name })) as { id: string }; const d = await must(db.from("devices").select(DEVICE_COLS).eq("id", r.id).single()) as Device; await reload(); setAdding(false); setWizard(d); }); }}><Field label="اسم الجهاز" hint="مثل مكان وجوده، ليسهل تمييزه"><input name="name" required maxLength={60} placeholder="قاعة 1" /></Field><button className="btn primary" disabled={busy}>متابعة</button></form></Modal>}
    {wizard && <Wizard device={wizard} live={data?.find((d) => d.id === wizard.id)} close={() => { setWizard(undefined); reload(); }} />}
    {del && <Confirm title={`حذف ${del.name}`} text="يتوقف الجهاز عن إرسال الحضور، وتُحذف روابط بصمات الطلاب عليه. سجل الحضور السابق يبقى محفوظًا." action="حذف الجهاز" onClose={() => setDel(undefined)} onYes={async () => { await must(db.from("devices").delete().eq("id", del.id).select("id").single()); await reload(); }} />}
  </div>;
}
