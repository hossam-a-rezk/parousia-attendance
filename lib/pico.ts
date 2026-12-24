// Installs files on a MicroPython board over USB (Web Serial) through the raw REPL.
type Port = { readable: ReadableStream<Uint8Array> | null; writable: WritableStream<Uint8Array> | null };

const enc = new TextEncoder();
export const pyString = (s: string) => '"' + [...enc.encode(s)].map((b) => (b >= 32 && b < 127 && b !== 34 && b !== 92 ? String.fromCharCode(b) : "\\x" + b.toString(16).padStart(2, "0"))).join("") + '"';

/** Secrets are written as UTF-8 byte strings, so Arabic or symbols in a Wi-Fi password survive. */
export const configFile = (c: { ssid: string; password: string; url: string; token: string; usb?: boolean }) =>
  `USB = ${c.usb ? "True" : "False"}\nSSID = b${pyString(c.ssid)}.decode()\nPASSWORD = b${pyString(c.password)}.decode()\nURL = ${pyString(c.url)}\nTOKEN = ${pyString(c.token)}\n`;

export class Pico {
  private buf = "";
  private reader: ReadableStreamDefaultReader<Uint8Array>;
  private writer: WritableStreamDefaultWriter<Uint8Array>;
  private waiting?: () => void;
  private ended = false;

  private pause: number;

  constructor(port: Port, pause = 8) {
    this.pause = pause;
    this.reader = port.readable!.getReader();
    this.writer = port.writable!.getWriter();
    this.pump();
  }
  private async pump() {
    const dec = new TextDecoder();
    try { for (;;) { const { value, done } = await this.reader.read(); if (done) break; this.buf += dec.decode(value, { stream: true }); this.waiting?.(); } }
    catch { /* cable removed or board reset */ }
    this.ended = true; this.waiting?.();
  }
  private async until(mark: string, ms: number): Promise<string> {
    const end = Date.now() + ms;
    for (;;) {
      const i = this.buf.indexOf(mark);
      if (i >= 0) { const out = this.buf.slice(0, i); this.buf = this.buf.slice(i + mark.length); return out; }
      const left = end - Date.now();
      if (this.ended || left <= 0) throw new Error(this.ended ? "DISCONNECTED" : "NO_RESPONSE");
      await new Promise<void>((r) => { const t = setTimeout(r, left); this.waiting = () => { clearTimeout(t); r(); }; });
      this.waiting = undefined;
    }
  }
  private async send(s: string) {
    const b = enc.encode(s);
    for (let i = 0; i < b.length; i += 256) { await this.writer.write(b.slice(i, i + 256)); if (this.pause) await new Promise((r) => setTimeout(r, this.pause)); }
  }
  async enter() {
    for (let n = 0; n < 4; n++) {
      await this.send("\r\x03\x03"); await new Promise((r) => setTimeout(r, this.pause * 25));
      this.buf = ""; await this.send("\r\x01");
      try { await this.until("raw REPL; CTRL-B to exit\r\n>", 2500); return; } catch (e) { if (this.ended) throw e; }
    }
    throw new Error("NO_MICROPYTHON");
  }
  async run(code: string, ms = 10_000) {
    await this.send(code + "\x04");
    await this.until("OK", 5000);
    const out = await this.until("\x04", ms), err = await this.until("\x04", 5000);
    await this.until(">", 2000);
    if (err.trim()) throw new Error("PICO: " + err.trim().split("\n").pop());
    return out;
  }
  async networks(): Promise<string[]> {
    const out = await this.run("import network,json\nw=network.WLAN(network.STA_IF)\nw.active(True)\nprint(json.dumps(sorted({s[0].decode() for s in w.scan() if s[0].strip(b'\\x00')})))", 20_000);
    return JSON.parse(out.trim());
  }
  async write(name: string, text: string, progress?: (done: number) => void) {
    const data = enc.encode(text);
    await this.run(`import ubinascii\nf=open(${pyString(name)},'wb')`);
    for (let i = 0; i < data.length; i += 768) {
      await this.run(`f.write(ubinascii.a2b_base64('${btoa(String.fromCharCode(...data.slice(i, i + 768)))}'))`);
      progress?.(Math.min(1, (i + 768) / data.length));
    }
    await this.run("f.close()");
    const size = Number((await this.run(`import os\nprint(os.stat(${pyString(name)})[6])`)).trim());
    if (size !== data.length) throw new Error("WRITE_FAILED");
  }
  async restart() { await this.send("import machine\nmachine.reset()\x04"); await new Promise((r) => setTimeout(r, this.pause * 30)); }
  async close() {
    await this.reader.cancel().catch(() => {}); this.reader.releaseLock();
    await this.writer.close().catch(() => {}); try { this.writer.releaseLock(); } catch { /* already released */ }
  }
}
