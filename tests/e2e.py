"""End-to-end check: runs the real Pico firmware against a simulated AS608 sensor and a running site.

Creates throwaway accounts, so use it on a fresh database with an unused setup code:
  APP=http://localhost:3000 SUPABASE_URL=... SUPABASE_KEY=... SETUP_CODE=... TEST_PASSWORD=... python tests/e2e.py

MODE=usb sends everything through the website's real cable relay (needs Node 22).
LECTURER=email skips account creation and uses an existing active lecturer, so the database need not be empty.
"""
import datetime, json, os, queue, subprocess, sys, threading, time as real, types, urllib.error, urllib.request
from zoneinfo import ZoneInfo

APP, SB, KEY = os.environ["APP"], os.environ["SUPABASE_URL"], os.environ["SUPABASE_KEY"]
PASSWORD = os.environ["TEST_PASSWORD"]


def http(url, body=None, token=None, method=None, prefer=None):
    h = {"Content-Type": "application/json", "apikey": KEY}
    if token: h["Authorization"] = "Bearer " + token
    if prefer: h["Prefer"] = prefer
    req = urllib.request.Request(url, None if body is None else json.dumps(body).encode(), h, method=method)
    try:
        with urllib.request.urlopen(req, timeout=30) as r: return r.status, json.loads(r.read() or b"null")
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b"null")


def ok(name, cond, detail=""):
    print(("PASS " if cond else "FAIL ") + name, "" if cond else detail, flush=True)
    if not cond: os._exit(1)


accounts = lambda b, t=None: http(SB + "/functions/v1/accounts", b, t)
login = lambda e: http(SB + "/auth/v1/token?grant_type=password", {"email": e, "password": PASSWORD})[1].get("access_token")
ADMIN, LECT = "e2e-admin@example.com", os.environ.get("LECTURER", "e2e-lecturer@example.com")
USB = os.environ.get("MODE") == "usb"

# --- accounts
rest = lambda path, body=None, t=None, method=None: http(SB + "/rest/v1/" + path, body, t or lect, method, "return=representation")
if "LECTURER" in os.environ:
    lect = login(LECT); ok("lecturer signs in", bool(lect))
else:
    ok("wrong setup code refused", accounts({"action": "setup", "code": "nope", "name": "x", "email": "x@example.com", "password": PASSWORD})[0] == 403)
    ok("weak password refused, code stays usable", accounts({"action": "setup", "code": os.environ["SETUP_CODE"], "name": "x", "email": ADMIN, "password": "123"})[1]["error"] == "WEAK_PASSWORD")
    r = accounts({"action": "setup", "code": os.environ["SETUP_CODE"], "name": "مدير تجريبي", "email": ADMIN, "password": PASSWORD}); ok("first admin created", r[0] == 200, r)
    ok("setup code works once", accounts({"action": "setup", "code": os.environ["SETUP_CODE"], "name": "x", "email": "x@example.com", "password": PASSWORD})[0] == 403)
    r = accounts({"action": "register", "name": "محاضر تجريبي", "email": LECT, "password": PASSWORD}); ok("lecturer request sent", r[0] == 200, r)
    admin, lect = login(ADMIN), login(LECT)
    ok("pending lecturer cannot add a course", rest("courses", {"name": "x"})[0] in (401, 403))
    me = rest("profiles?select=*")[1]; ok("lecturer sees only their own profile", len(me) == 1 and me[0]["status"] == "pending", me)
    ok("lecturer cannot use admin actions", accounts({"action": "reset_password", "user_id": me[0]["id"], "password": PASSWORD}, lect)[0] == 403)
    ok("admin approves", len(rest("profiles?id=eq." + me[0]["id"], {"status": "active"}, admin, "PATCH")[1]) == 1)

# --- course data
now = datetime.datetime.now(ZoneInfo("Africa/Cairo"))
start, end = now - datetime.timedelta(minutes=20), now + datetime.timedelta(minutes=90)
if start.date() != end.date(): start, end = now.replace(hour=0, minute=0), now.replace(hour=23, minute=59)
course = rest("courses", {"name": "شبكات الحاسب"})[1][0]["id"]
sts = rest("students", [{"full_name": n, "code": c, "lcd_name": l, "group_name": "أ"} for n, c, l in [("سارة علي", "1001", "Sara Ali"), ("عمر حسن", "1002", None), ("منى أحمد", "1003", "Mona Ahmed")]])[1]
rest("enrollments", [{"course_id": course, "student_id": s["id"]} for s in sts])
r = rest("lectures", {"course_id": course, "title": "محاضرة تجريبية", "weekdays": [now.isoweekday() % 7], "start_time": start.strftime("%H:%M"), "end_time": end.strftime("%H:%M"), "from_date": str(now.date())}); ok("lecture saved", r[0] == 201, r)
dev = rest("rpc/create_device", {"p_name": "قاعة 1"})[1]
r = http(APP + "/api/device/scan", {"finger_id": 1}, "wrong-token"); ok("wrong device token gets 401", r[0] == 401, r)
ok("malformed scan gets 400", http(APP + "/api/device/scan", {"finger_id": "x"}, dev["token"])[0] == 400)


# --- simulated hardware
class Sensor:
    """AS608 command set over UART. Slot 7 already holds an unlinked finger."""
    def __init__(self, *a, **k): self.out, self.finger, self.img, self.buf, self.store, self.model = b"", None, None, {}, {7: "old"}, None
    def any(self): return len(self.out)
    def read(self): b, self.out = self.out[:11], self.out[11:]; return b  # arrives in pieces, like real serial
    def write(self, p):
        assert p[:7] == b"\xEF\x01\xFF\xFF\xFF\xFF\x01" and sum(p[6:-2]) & 0xFFFF == (p[-2] << 8 | p[-1]), "bad packet"
        c, a = p[9], p[10:-2]; r = b"\x01"
        if c == 0x13: r = b"\x00"
        elif c == 0x01: self.img = self.finger; r = b"\x00" if self.finger else b"\x02"
        elif c == 0x02: self.buf[a[0]] = self.img; r = b"\x00" if self.img else b"\x06"
        elif c == 0x04:
            hit = next((s for s, f in self.store.items() if f == self.buf.get(1)), None)
            r = b"\x09\x00\x00\x00\x00" if hit is None else bytes([0, hit >> 8, hit & 255, 0, 120])
        elif c == 0x05: same = self.buf.get(1) == self.buf.get(2); self.model = self.buf.get(1); r = b"\x00" if same else b"\x0A"
        elif c == 0x06: self.store[a[1] << 8 | a[2]] = self.model; r = b"\x00"
        elif c == 0x0C: self.store.pop(a[0] << 8 | a[1], None); r = b"\x00"
        elif c == 0x1F: t = bytearray(32); [t.__setitem__(s // 8, t[s // 8] | 1 << s % 8) for s in self.store]; r = b"\x00" + bytes(t)
        b = b"\x07" + bytes([0, len(r) + 2]) + r; self.out += b"\x00\xEF" + b"\xEF\x01\xFF\xFF\xFF\xFF" + b + bytes([sum(b) >> 8, sum(b) & 255])


class Wlan:
    up = True
    def __init__(self, *_): pass
    def active(self, *_): return True
    def connect(self, *_): pass
    def isconnected(self): return Wlan.up
    def ifconfig(self): return ("10.0.0.2",)


class Response:
    def __init__(self, s, b): self.status_code, self.b = s, b
    def json(self): return self.b
    def close(self): pass


def post(url, data, headers, timeout): return Response(*http(url, json.loads(data), headers["Authorization"][7:]))


SPEED = 1.5 if USB else 4  # the cable has real one-second reply limits
inbox = queue.Queue()
fake_time = types.SimpleNamespace(sleep=lambda s: real.sleep(s / SPEED), sleep_ms=lambda m: real.sleep(m / 1000 / SPEED), ticks_ms=lambda: int(real.monotonic() * 1000 * SPEED), ticks_diff=lambda a, b: a - b, time=lambda: int(real.time()))
sys.modules.update(time=fake_time, machine=types.SimpleNamespace(UART=Sensor, Pin=lambda n: n, I2C=lambda *a, **k: types.SimpleNamespace(scan=lambda: [0x27], writeto=lambda *a: None)),
                   network=types.SimpleNamespace(WLAN=Wlan, STA_IF=0), requests=types.SimpleNamespace(post=post), select=types.SimpleNamespace(POLLIN=1, poll=lambda: types.SimpleNamespace(register=lambda *a: None, poll=lambda ms: not inbox.empty() or real.sleep(0.002))),
                   config=types.SimpleNamespace(USB=USB, SSID="x", PASSWORD="y", URL=APP, TOKEN=dev["token"]))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "public", "firmware"))
import main as fw

if USB:
    cable = subprocess.Popen(["node", "--experimental-strip-types", "--no-warnings", os.path.join(os.path.dirname(__file__), "relay.ts"), APP], stdin=subprocess.PIPE, stdout=subprocess.PIPE)

    def from_site():
        while b := cable.stdout.read(1): inbox.put(b.decode())

    def to_site(*a):
        # Wlan.up = False stands for "nobody has the website open"
        if Wlan.up: cable.stdin.write((" ".join(map(str, a)) + "\r\n").encode()); cable.stdin.flush()

    threading.Thread(target=from_site, daemon=True).start()
    fw.print, fw.sys = to_site, types.SimpleNamespace(stdin=types.SimpleNamespace(read=lambda n: inbox.get()))


def screen(line1, line2=None, limit=40):
    end = real.monotonic() + limit
    while real.monotonic() < end:
        if fw.lcd.last and fw.lcd.last[0] == line1 and (line2 is None or fw.lcd.last[1] == line2): return True
        real.sleep(0.01)
    return False


def touch(finger, line1, line2, name):
    ok("ready for next finger", screen("System Ready"), fw.lcd.last)
    fw.uart.finger = finger; got = screen(line1, line2); fw.uart.finger = None; ok(name, got, fw.lcd.last)


def enroll(student, first, second, name, expect):
    cid = rest("rpc/request_enroll", {"p_student": student, "p_device": dev["id"]})[1]
    ok("LCD asks for a finger", screen("NEW FINGERPRINT", "Put finger"), fw.lcd.last); fw.uart.finger = first
    if second:
        ok("LCD asks to lift it", screen("Good"), fw.lcd.last); fw.uart.finger = None
        ok("LCD asks again", screen("NEW FINGERPRINT", "Same finger"), fw.lcd.last); fw.uart.finger = second
    for _ in range(60):
        c = rest(f"device_commands?id=eq.{cid}")[1][0]
        if c["status"] in ("done", "failed"): break
        real.sleep(0.3)
    fw.uart.finger = None; ok(name, (c["status"], c["message"]) == expect, c); return c["finger_id"]


threading.Thread(target=fw.main, daemon=True).start()
ok("device boots to System Ready", screen("System Ready"), fw.lcd.last)
d = rest("devices?select=last_seen_at,sensor_ok,used_slots")[1][0]; ok("site sees the device and its stored finger", d["last_seen_at"] and d["sensor_ok"] and d["used_slots"] == [7], d)
ok("token hash is not readable", rest("devices?select=token_hash")[0] in (401, 403))
touch("sara", "ACCESS DENIED", "NOT REGISTERED", "unknown finger is refused")
slot = enroll(sts[0]["id"], "sara", "sara", "Sara enrolled from the website", ("done", None)); ok("template stored in the chosen slot", fw.uart.store[slot] == "sara")
enroll(sts[1]["id"], "omar", "other", "two different fingers are rejected", ("failed", "MISMATCH"))
enroll(sts[1]["id"], "sara", None, "a finger already on the sensor is rejected", ("failed", f"DUPLICATE:{slot}"))
enroll(sts[1]["id"], "omar", "omar", "Omar enrolled on retry", ("done", None))
touch("sara", "LATE", "Sara Ali", "20 minutes late is LATE")
touch("sara", "ALREADY RECORDED", "Sara Ali", "second touch is not recorded twice")
touch("old", "UNKNOWN USER", "NOT REGISTERED", "stored finger without a student")
Wlan.up = False; touch("omar", "SAVED OFFLINE", None, "scan without Wi-Fi is kept"); Wlan.up = True
for _ in range(60):
    marks = rest("attendance?select=status,delay_min,students(full_name)&order=delay_min")[1]
    if len(marks) == 2: break
    real.sleep(0.5)
ok("offline scan arrives after Wi-Fi returns", len(marks) == 2 and all(m["status"] == "late" for m in marks), marks)
rest(f"fingerprints?student_id=eq.{sts[0]['id']}", method="DELETE")
for _ in range(80):
    if slot not in fw.uart.store: break
    real.sleep(0.3)
ok("removing a fingerprint erases it from the sensor", slot not in fw.uart.store and 7 in fw.uart.store, fw.uart.store)
r = http(APP + "/api/attendance", {"token": dev["token"], "student_id": 99, "student_name": "x", "status": "Present", "date": "x", "time": "x"}); ok("original firmware payload is understood", r[0] == 200 and r[1]["result"] == "unknown", r)
print("ALL PASSED", flush=True); os._exit(0)
