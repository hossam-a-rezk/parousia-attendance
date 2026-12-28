# Parousia attendance reader: Raspberry Pi Pico 2 W + AS608 + 16x2 I2C LCD.
# Wiring: LCD SDA=GP2, SCL=GP3. AS608 RX=GP4 (Pico TX), TX=GP5 (Pico RX).
from machine import UART, Pin, I2C
import time
import json
import sys
import select

import config
from lcd import Lcd

USB = getattr(config, "USB", False)  # True: talk through the USB cable and the open website
if not USB:
    import network
    try:
        import requests
    except ImportError:
        import urequests as requests

lcd = Lcd(I2C(1, sda=Pin(2), scl=Pin(3), freq=100000))
uart = UART(1, baudrate=57600, tx=Pin(4), rx=Pin(5), timeout=500)
wifi = None if USB else network.WLAN(network.STA_IF)

ADDRESS = b"\xFF\xFF\xFF\xFF"
POLL_MS = 6000
MAX_QUEUE = 300
queue = []  # scans taken while offline: (finger_id, seconds clock)
slots = None
linked = False  # USB only: did the website answer the last request?
request_id = time.ticks_ms() & 0xFFFF


# ------------------------------------------------------------------ network
def usb_read(buf, want_ack, limit_ms):
    """Waits for the website's next line about the current request."""
    poller = select.poll()
    poller.register(sys.stdin, select.POLLIN)
    start = time.ticks_ms()
    while time.ticks_diff(time.ticks_ms(), start) < limit_ms:
        if not poller.poll(10):
            continue
        ch = sys.stdin.read(1)
        if ch not in ("\n", "\r"):
            buf.append(ch)
            if len(buf) > 2000:
                buf.clear()
            continue
        line = "".join(buf)
        buf.clear()
        if not line.startswith("@BASMA "):
            continue
        try:
            m = json.loads(line[7:])
        except ValueError:
            continue
        if m.get("id") == request_id and (want_ack or "status" in m):
            return m
    return None


def usb_post(path, body):
    global linked, request_id
    request_id = (request_id + 1) & 0xFFFFFF
    print("@BASMA " + json.dumps({"id": request_id, "path": path, "token": config.TOKEN, "body": body}))
    buf = []
    m = usb_read(buf, True, 1000)  # the website confirms at once, so a closed page costs one second
    linked = m is not None
    if m and "status" not in m:
        m = usb_read(buf, False, 15000)
    return m["data"] if m and m["status"] in (200, 401) else None


def connect_wifi(wait_s=15):
    if wifi.isconnected():
        return True
    lcd.show("Connecting WiFi", "Please wait...")
    try:
        wifi.active(True)
        wifi.connect(config.SSID, config.PASSWORD)
        for _ in range(wait_s * 2):
            if wifi.isconnected():
                print("WiFi connected:", wifi.ifconfig()[0])
                return True
            time.sleep_ms(500)
    except OSError as e:
        print("WiFi error:", e)
    return False


def post(path, body):
    """Returns the server's answer, or None when it could not be reached."""
    if USB:
        return usb_post(path, body)
    if not wifi.isconnected():
        return None
    r = None
    try:
        headers = {"Content-Type": "application/json", "Authorization": "Bearer " + config.TOKEN}
        r = requests.post(config.URL + "/api/device/" + path, data=json.dumps(body), headers=headers, timeout=12)
        if r.status_code in (200, 401):
            return r.json()
        print("HTTP", r.status_code)
    except Exception as e:
        print("Request failed:", e)
    finally:
        if r:
            r.close()
    return None


def flush_queue():
    while queue:
        finger, taken = queue[0]
        answer = post("scan", {"finger_id": finger, "age_s": max(0, int(time.time() - taken))})
        if answer is None or answer.get("error"):
            return
        queue.pop(0)


# ------------------------------------------------------------------- sensor
def read_response(limit_ms):
    data = bytearray()
    start = time.ticks_ms()
    while time.ticks_diff(time.ticks_ms(), start) < limit_ms:
        if uart.any():
            data.extend(uart.read() or b"")
        while len(data) >= 2 and data[0:2] != b"\xEF\x01":
            data = data[1:]
        if len(data) >= 9:
            length = (data[7] << 8) | data[8]
            if data[2:6] != ADDRESS or data[6] != 0x07 or not 3 <= length <= 256:
                data = data[1:]
                continue
            if len(data) >= 9 + length:
                p = bytes(data[:9 + length])
                if (sum(p[6:-2]) & 0xFFFF) == ((p[-2] << 8) | p[-1]):
                    return p[9:-2]
                data = data[1:]
                continue
        time.sleep_ms(2)
    return None


def command(code, params=b"", limit_ms=1500):
    """Returns (confirmation, data); confirmation is None when the sensor is silent."""
    while uart.any():
        uart.read()
    payload = bytes([code]) + params
    n = len(payload) + 2
    body = bytes([0x01, n >> 8, n & 0xFF]) + payload
    check = sum(body) & 0xFFFF
    uart.write(b"\xEF\x01" + ADDRESS + body + bytes([check >> 8, check & 0xFF]))
    r = read_response(limit_ms)
    return (r[0], r[1:]) if r else (None, b"")


def sensor_ready():
    return command(0x13, b"\x00\x00\x00\x00")[0] == 0


def read_slots():
    """Fingerprint numbers already stored on the sensor, or None if unsupported."""
    code, table = command(0x1F, b"\x00")
    if code != 0 or len(table) < 32:
        return None
    return [i for i in range(256) if table[i // 8] >> (i % 8) & 1]


def search():
    """Returns (confirmation, finger_id) for the finger held in buffer 1."""
    code, d = command(0x04, b"\x01\x00\x00\x03\xE8", 2500)
    return code, ((d[0] << 8) | d[1]) if code == 0 and len(d) >= 4 else None


def wait_finger(present, limit_ms):
    start = time.ticks_ms()
    while time.ticks_diff(time.ticks_ms(), start) < limit_ms:
        code = command(0x01)[0]
        if (present and code == 0) or (not present and code == 2):
            return True
        time.sleep_ms(100)
    return False


# ------------------------------------------------------------------ actions
def enroll(finger_id):
    """Two reads of the same finger, stored under finger_id. Returns (ok, message)."""
    for buf in (1, 2):
        lcd.show("NEW FINGERPRINT", "Put finger" if buf == 1 else "Same finger")
        if not wait_finger(True, 25000):
            return False, "TIMEOUT"
        if command(0x02, bytes([buf]))[0] != 0:
            return False, "UNCLEAR"
        if buf == 1:
            found = search()[1]
            if found is not None and found != finger_id:
                return False, "DUPLICATE:%d" % found
            lcd.show("Good", "Lift your finger")
            if not wait_finger(False, 15000):
                return False, "TIMEOUT"
    if command(0x05)[0] != 0:
        return False, "MISMATCH"
    if command(0x06, bytes([1, finger_id >> 8, finger_id & 0xFF]))[0] != 0:
        return False, "STORE"
    return True, None


def run_command(c):
    global slots
    if c["kind"] == "enroll":
        ok, message = enroll(c["finger_id"])
        lcd.show("SAVED" if ok else "NOT SAVED", "Fingerprint %d" % c["finger_id"] if ok else "Try again")
    else:
        ok = command(0x0C, bytes([c["finger_id"] >> 8, c["finger_id"] & 0xFF, 0, 1]))[0] == 0
        message = None if ok else "DELETE"
    for _ in range(3):
        if post("result", {"command_id": c["id"], "ok": ok, "message": message}) is not None:
            break
        time.sleep(1)
    slots = read_slots()
    if c["kind"] == "enroll":
        time.sleep(2)
        wait_finger(False, 10000)


def recognize():
    if command(0x02, b"\x01")[0] != 0:
        lcd.show("Scan Failed", "Try Again")
        return
    code, finger = search()
    if code == 0x09:
        lcd.show("ACCESS DENIED", "NOT REGISTERED")
    elif finger is None:
        lcd.show("Sensor Error", "Try Again")
    else:
        lcd.show("Please wait", "Recording...")
        answer = post("scan", {"finger_id": finger, "age_s": 0})
        if answer is None:
            if len(queue) < MAX_QUEUE:
                queue.append((finger, time.time()))
                lcd.show("SAVED OFFLINE", "Sent when online")
            else:
                lcd.show("MEMORY FULL", "Open website" if USB else "Check WiFi")
        else:
            lcd.show(answer.get("line1", "ERROR"), answer.get("line2", ""))


def poll():
    if not USB and not connect_wifi(5):
        lcd.show("NO WIFI", "Scans are saved")
        return
    flush_queue()
    answer = post("poll", {"slots": slots, "sensor_ok": True})
    if answer and answer.get("error") == "BAD_TOKEN":
        lcd.show("DEVICE NOT", "AUTHORIZED")
        time.sleep(5)
    elif answer and answer.get("command"):
        run_command(answer["command"])


def main():
    global slots
    print("Starting Parousia attendance reader")
    lcd.show("Fingerprint", "Initializing...")
    if not USB:
        connect_wifi()
    while not sensor_ready():
        lcd.show("Sensor Error", "Check AS608")
        if USB or connect_wifi(5):
            post("poll", {"sensor_ok": False})
        time.sleep(3)
    slots = read_slots()
    poll()
    last_poll = time.ticks_ms()
    while True:
        lcd.show("Open website" if USB and not linked else "System Ready", "put your finger")
        code = command(0x01)[0]
        if code == 0:
            recognize()
            time.sleep(2)
            wait_finger(False, 10000)
            last_poll = time.ticks_ms()
        elif time.ticks_diff(time.ticks_ms(), last_poll) > POLL_MS:
            poll()
            last_poll = time.ticks_ms()
        time.sleep_ms(100)


if __name__ == "__main__":
    main()
