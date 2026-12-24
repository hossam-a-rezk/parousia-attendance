import assert from "node:assert/strict";
import { test } from "node:test";
import { relay } from "../lib/usb.ts";

function port() {
  let c!: ReadableStreamDefaultController<Uint8Array>; let out = "";
  return { readable: new ReadableStream<Uint8Array>({ start(x) { c = x; } }), writable: new WritableStream<Uint8Array>({ write(b) { out += new TextDecoder().decode(b); } }), send: (s: string) => c.enqueue(new TextEncoder().encode(s)), end: () => c.close(), lines: () => out.trim().split("\n").filter(Boolean).map((l) => JSON.parse(l.slice(7))) };
}
const wait = () => new Promise((r) => setTimeout(r, 30));

test("relays split lines, ignores logs and unknown paths, and reports lost internet", async () => {
  const calls: [string, RequestInit][] = [], real = globalThis.fetch; let fail = false;
  globalThis.fetch = (async (u: string, i: RequestInit) => { calls.push([u, i]); if (fail) throw new Error("offline"); return Response.json({ ok: true }); }) as typeof fetch;
  try {
    const p = port(), done = relay(p, { base: "http://s" });
    p.send('[LCD] hello\r\n@BASMA {"id":1,"path":"sc'); p.send('an","token":"T","body":{"finger_id":3}}\r\n@BASMA {"id":2,"path":"../admin","token":"T","body":{}}\r\n@BASMA {bad\r\n'); await wait();
    assert.equal(calls.length, 1); assert.equal(calls[0][0], "http://s/api/device/scan"); assert.equal((calls[0][1].headers as Record<string, string>).Authorization, "Bearer T");
    assert.deepEqual(p.lines(), [{ id: 1, ack: true }, { id: 1, status: 200, data: { ok: true } }]);
    fail = true; p.send('@BASMA {"id":3,"path":"poll","token":"T","body":{}}\r\n'); await wait();
    assert.deepEqual(p.lines().at(-1), { id: 3, status: 0, data: null });
    p.end(); await done;
  } finally { globalThis.fetch = real; }
});
test("stops at once and frees the port when aborted", async () => {
  const p = port(), a = new AbortController(), done = relay(p, { signal: a.signal }); a.abort(); await done;
  assert.equal(p.readable.locked, false); assert.equal(p.writable.locked, false);
});
