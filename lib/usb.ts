// Passes requests from a reader on the USB cable to the site's device API.
// The @BASMA tag is the old project name. Installed boards use it, so it must not change.
// The board prints "@BASMA {id,path,token,body}" and gets "@BASMA {id,ack}" then "@BASMA {id,status,data}".
export type SerialStreams = { readable: ReadableStream<Uint8Array> | null; writable: WritableStream<Uint8Array> | null };
const MARK = "@BASMA ", PATHS = ["scan", "poll", "result"];

/** Runs until the cable is removed or `signal` aborts. `onRequest` fires for every request from the board. */
export async function relay(port: SerialStreams, opt: { base?: string; signal?: AbortSignal; onRequest?: () => void } = {}) {
  const reader = port.readable!.getReader(), writer = port.writable!.getWriter();
  const dec = new TextDecoder(), enc = new TextEncoder();
  const say = (m: object) => writer.write(enc.encode(MARK + JSON.stringify(m) + "\n"));
  const stop = () => { reader.cancel().catch(() => {}); };
  opt.signal?.addEventListener("abort", stop);
  if (opt.signal?.aborted) stop();
  let buf = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop()!.slice(-8000);
      for (const line of lines) {
        const at = line.indexOf(MARK);
        if (at < 0) continue;
        let m: { id: number; path: string; token: string; body: unknown };
        try { m = JSON.parse(line.slice(at + MARK.length)); } catch { continue; }
        if (!PATHS.includes(m.path) || typeof m.token !== "string") continue;
        await say({ id: m.id, ack: true });
        opt.onRequest?.();
        try {
          const r = await fetch(`${opt.base ?? ""}/api/device/${m.path}`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${m.token}` }, body: JSON.stringify(m.body), signal: AbortSignal.timeout(12_000) });
          await say({ id: m.id, status: r.status, data: await r.json() });
        } catch { await say({ id: m.id, status: 0, data: null }); } // no internet: the board keeps the scan
      }
    }
  } finally {
    opt.signal?.removeEventListener("abort", stop);
    reader.releaseLock(); writer.releaseLock();
  }
}
