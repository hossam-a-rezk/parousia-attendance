// Runs the website's cable relay over stdin/stdout, so e2e.py can plug the firmware into it.
import { Readable, Writable } from "node:stream";
import { relay } from "../lib/usb.ts";

await relay({ readable: Readable.toWeb(process.stdin) as ReadableStream<Uint8Array>, writable: Writable.toWeb(process.stdout) as WritableStream<Uint8Array> }, { base: process.argv[2] });
