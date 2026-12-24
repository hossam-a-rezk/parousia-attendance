# بصمة | Basma attendance

Fingerprint attendance for lectures. A Raspberry Pi Pico 2 W with an AS608 sensor and a 16x2 LCD sends each scan to the website, which finds the right lecture and marks the student present, late or absent.

Built with Next.js, Supabase (Postgres, Auth, Edge Functions) and MicroPython.

## What it does

- Admin and lecturer accounts. Lecturers request an account and an admin approves it.
- Courses, weekly or one-off lectures, and separate late/absent rules for each lecture.
- Students linked to fingerprint numbers. Fingerprints are enrolled from the website while the student touches the reader.
- Live attendance sheet with manual correction. Students who never scan are marked absent when the lecture ends.
- Grades by hand or from Excel/CSV.
- Reports per course, group or student, with Excel, CSV and PDF (print) export.
- Absence-risk and grade forecasts, shown with their measured error. When a model does not beat a simple average, the site says so and shows the average.

## Connect a reader

1. Wire it: LCD SDA to GP2, SCL to GP3. AS608 RX to GP4, TX to GP5. Shared GND.
2. Install [MicroPython for Pico 2 W](https://micropython.org/download/RPI_PICO2_W/).
3. On the site, open **أجهزة البصمة**, add a device, and follow the steps. In Chrome or Edge the site installs the program over USB; in other browsers it downloads three files to copy with Thonny.

Two connection types, chosen during installation:

- **USB cable:** the reader stays plugged into a computer and the open website (Chrome or Edge) passes its requests on. No Wi-Fi needed. If the page is closed the reader shows `Open website`, keeps scans in memory, and sends them when the page is open again.
- **Wi-Fi:** the reader works on its own over a 2.4GHz network.

Firmware lives in `public/firmware`. Wi-Fi details go into `config.py` on the board and are never sent to the site. Scans taken without a connection are kept in memory and sent later; they are lost if the board loses power first.

## Device API

All requests are `POST` JSON with `Authorization: Bearer <device token>`.

| Path | Body | Purpose |
| --- | --- | --- |
| `/api/device/scan` | `finger_id`, `age_s` | Record a scan; returns the two LCD lines |
| `/api/device/poll` | `slots`, `sensor_ok` | Heartbeat; returns a pending enroll or delete command |
| `/api/device/result` | `command_id`, `ok`, `message` | Report the outcome of a command |
| `/api/attendance` | `token`, `student_id` | Accepts the payload of the original Google Sheets firmware |

## Run it yourself

1. Create a Supabase project, run `supabase/migrations`, and deploy `supabase/functions/accounts` with JWT verification off (the function does its own checks).
2. Choose a one-time setup code and store its hash:
   `insert into private.setup (code_hash) values (sha256(convert_to('YOUR-CODE', 'UTF8')));`
3. Copy `.env.example` to `.env.local`, fill it in, then `npm install` and `npm run dev`.
4. Open `/setup#YOUR-CODE` to create the first admin.

## Tests

`npm test` runs the unit tests. `tests/e2e.py` runs the real firmware against a simulated sensor and a running site; it creates accounts, so use an empty database.
