# 16x2 HD44780 display behind a PCF8574 I2C backpack.
import time


class Lcd:
    def __init__(self, i2c):
        self.i2c = i2c
        found = i2c.scan()
        self.addr = next((a for a in found if 0x20 <= a <= 0x27 or 0x38 <= a <= 0x3F), None)
        self.last = None
        if self.addr is None:
            print("LCD not found, continuing without it")
            return
        time.sleep_ms(50)
        for n in (0x3, 0x3, 0x3, 0x2):
            self._nibble(n << 4, 0)
            time.sleep_ms(5)
        for c in (0x28, 0x0C, 0x06, 0x01):
            self._byte(c, 0)
            time.sleep_ms(3)

    def _nibble(self, high, rs):
        v = high | 0x08 | rs  # 0x08 keeps the backlight on
        self.i2c.writeto(self.addr, bytes([v | 0x04, v]))

    def _byte(self, b, rs):
        self._nibble(b & 0xF0, rs)
        self._nibble((b << 4) & 0xF0, rs)

    def show(self, line1, line2=""):
        if (line1, line2) == self.last:
            return
        self.last = (line1, line2)
        print("[LCD]", line1, "|", line2)
        if self.addr is None:
            return
        try:
            for start, text in ((0x80, line1), (0xC0, line2)):
                self._byte(start, 0)
                for ch in "{:<16}".format(text[:16]):
                    self._byte(ord(ch) if 32 <= ord(ch) < 127 else 63, 1)
        except OSError as e:
            print("LCD error:", e)
            self.last = None
