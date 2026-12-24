import { deviceCall, int } from "@/lib/device-api";

export const POST = (req: Request) => deviceCall(req, "device_scan", (b) => {
  const finger = int(b.finger_id, 0, 999);
  return finger === null ? null : { p_finger_id: finger, p_age_s: int(b.age_s, 0, 86400) ?? 0 };
});
