# Parousia attendance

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
3. On the site, open **Fingerprint readers**, add a device, and follow the steps. In Chrome or Edge the site installs the program over USB; in other browsers it downloads three files to copy with Thonny.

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

## Reports, attendance grades and predictions

- **Reports:** one column chart for all students and one for each student, on a 0 to 100% axis, for any date range. Columns are weeks, or months when the period is longer than 12 weeks. "PDF per student" prints a report for each student.
- **Attendance grades** (Grades page): the lecturer saves a period, how many sessions count and the total marks. Marks = attended / sessions x total. If more sessions were held than the number set, the first ones count. Sessions not held yet count as missed. The lecturer can adjust one student without changing the attendance record. These marks stay out of the academic total.
- **Prediction for one student** (Insights): one written prediction from academic grades and one from attendance, using the full report or a saved attendance grade.

## Fail-risk model

Insights shows each student's chance of failing. `POST /api/insights/risk` runs the weights in `lib/risk-model.json` and receives only a grade ratio and an absence ratio, never a name or code.

| Input | Test accuracy | Always guessing the common answer | 5-fold accuracy | Data |
| --- | --- | --- | --- | --- |
| Grades so far | 91.5% (130 students) | 84.6% | 93.2% | [UCI student performance](https://www.kaggle.com/datasets/larsen0966/student-performance-data-set), real, CC0 |
| Absences | 91.6% (479 students) | 53.2% | 89.5% | [Students Performance Dataset](https://www.kaggle.com/datasets/rabieelkharoua/students-performance-dataset) by Rabie El Kharoua, **synthetic**, CC BY 4.0 |

Limits: both datasets describe secondary-school students, not this site's users. The absence model reads the dataset's 0 to 30 absences as a share of lectures missed. Use the result for early follow-up, not for decisions.

Retrain with `pip install scikit-learn pandas` and `python ml/train.py`. The script refuses to save a model below 80% test accuracy or no better than the simple guess.

## Tests

`npm test` runs the unit tests. `tests/e2e.py` runs the real firmware against a simulated sensor and a running site; it creates accounts, so use an empty database.
