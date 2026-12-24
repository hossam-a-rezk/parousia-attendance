import assert from "node:assert/strict";
import { test } from "node:test";
import { configFile, Pico } from "../lib/pico.ts";

/** Speaks MicroPython's raw REPL protocol and keeps written files. */
function board() {
  let out!: ReadableStreamDefaultController<Uint8Array>, raw = false, src = "", name = ""; const files: Record<string, string> = {}; let reset = false;
  const say = (s: string) => { for (const part of s.match(/[\s\S]{1,5}/g) ?? []) out.enqueue(new TextEncoder().encode(part)); };
  const exec = (code: string) => {
    let m;
    if ((m = code.match(/f=open\("(.+?)",'wb'\)/))) { name = m[1]; files[name] = ""; }
    else if ((m = code.match(/a2b_base64\('(.*)'\)/))) files[name] += Buffer.from(m[1], "base64").toString("latin1");
    else if ((m = code.match(/os\.stat\("(.+?)"\)/))) return [files[m[1]].length + "\r\n", ""];
    else if (code.includes("w.scan()")) return ['["Home", "PicoWiFi"]\r\n', ""];
    else if (code.includes("machine.reset")) reset = true;
    else if (code.includes("boom")) return ["", "Traceback\r\nValueError: boom\r\n"];
    return ["", ""];
  };
  return { files, get reset() { return reset; }, readable: new ReadableStream<Uint8Array>({ start(c) { out = c; } }), writable: new WritableStream<Uint8Array>({ write(b) {
    for (const ch of new TextDecoder().decode(b)) {
      if (ch === "\x01") { raw = true; src = ""; say("\r\nraw REPL; CTRL-B to exit\r\n>"); } else if (ch === "\x03") src = "";
      else if (raw && ch === "\x04") { const [o, e] = exec(src); src = ""; say(`OK${o}\x04${e}\x04>`); } else src += ch;
    }
  } }) };
}
test("installs files byte for byte, lists networks and restarts", async () => {
  const b = board(), p = new Pico(b, 0); await p.enter();
  assert.deepEqual(await p.networks(), ["Home", "PicoWiFi"]);
  const text = "# مرحبا\n" + "x = 'quote\\\\'\n".repeat(300); await p.write("main.py", text);
  assert.equal(Buffer.from(b.files["main.py"], "latin1").toString("utf8"), text);
  await assert.rejects(p.run("boom"), /ValueError: boom/);
  await p.restart(); await p.close(); assert.ok(b.reset);
});
test("a silent board gives a clear error", async () => {
  const p = new Pico({ readable: new ReadableStream({ start(c) { setTimeout(() => c.close(), 20); } }), writable: new WritableStream() }, 0);
  await assert.rejects(p.enter(), /DISCONNECTED|NO_MICROPYTHON/);
});
test("config records the connection type", () => {
  const c = { ssid: "", password: "", url: "u", token: "t" };
  assert.match(configFile({ ...c, usb: true }), /^USB = True$/m); assert.match(configFile(c), /^USB = False$/m);
});
test("config survives quotes, Arabic and backslashes", () => {
  const c = configFile({ ssid: "شبكة", password: 'a"b\\c\n', url: "https://x.y", token: "t" });
  assert.ok(c.includes('a\\x22b\\x5cc\\x0a') && !/[^\x00-\x7f]/.test(c));
});
