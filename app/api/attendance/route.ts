import { deviceCall, int } from "@/lib/device-api";

// Accepts the payload of the original Google Sheets firmware, so an old device
// only needs its URL and TOKEN changed. The server clock is used, not the device's.
export const POST = (req: Request) => deviceCall(req, "device_scan", (b) => {
  const finger = int(b.student_id, 0, 999);
  return finger === null ? null : { p_finger_id: finger, p_age_s: 0 };
});
