import { deviceCall, int } from "@/lib/device-api";

export const POST = (req: Request) => deviceCall(req, "device_poll", (b) => ({
  p_slots: Array.isArray(b.slots) && b.slots.length <= 1000 && b.slots.every((s) => int(s, 0, 999) !== null) ? b.slots : null,
  p_sensor_ok: b.sensor_ok !== false,
}));
