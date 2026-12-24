import { deviceCall, int } from "@/lib/device-api";

export const POST = (req: Request) => deviceCall(req, "device_result", (b) => {
  const id = int(b.command_id, 1, Number.MAX_SAFE_INTEGER);
  return id === null ? null : { p_command_id: id, p_ok: b.ok === true, p_message: typeof b.message === "string" ? b.message : null };
});
