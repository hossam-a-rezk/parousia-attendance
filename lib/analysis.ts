// Attendance statistics and small, inspectable prediction models. Pure functions, no I/O.
export type Obs = { student: string; at: number; weekday: number; status: "present" | "late" | "absent"; delay: number };
export type Summary = { total: number; present: number; late: number; absent: number; rate: number | null; lateRate: number | null; absentRate: number | null; avgDelay: number | null };

export const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);

export function summarize(obs: Obs[]): Summary {
  const c = { present: 0, late: 0, absent: 0 };
  for (const o of obs) c[o.status]++;
  const total = obs.length, r = (n: number) => (total ? n / total : null);
  // Early and on-time arrivals count as zero minutes; people who never came are left out.
  return { total, ...c, rate: r(c.present + c.late), lateRate: r(c.late), absentRate: r(c.absent), avgDelay: mean(obs.filter((o) => o.status !== "absent").map((o) => o.delay)) };
}

export function groupBy<T>(rows: T[], key: (t: T) => string) {
  const m = new Map<string, T[]>();
  for (const r of rows) { const k = key(r); const g = m.get(k); if (g) g.push(r); else m.set(k, [r]); }
  return m;
}

export function correlation(x: number[], y: number[]) {
  const mx = mean(x), my = mean(y);
  if (mx == null || my == null || x.length < 3) return null;
  let a = 0, b = 0, c = 0;
  x.forEach((v, i) => { a += (v - mx) * (y[i] - my); b += (v - mx) ** 2; c += (y[i] - my) ** 2; });
  return b && c ? a / Math.sqrt(b * c) : null;
}

// ---------------------------------------------------------------- absence risk
const PRIOR = 3;
/** What is known about a student before a lecture: overall, recent, late and same-weekday behaviour. */
export function features(hist: Obs[], weekday: number, base: number): number[] {
  const n = hist.length, abs = hist.filter((o) => o.status === "absent").length;
  const rate = (abs + PRIOR * base) / (n + PRIOR);
  const last = hist.slice(-3), same = hist.filter((o) => o.weekday === weekday);
  return [
    rate,
    (last.filter((o) => o.status === "absent").length + rate) / (last.length + 1),
    n ? hist.filter((o) => o.status === "late").length / n : 0,
    (same.filter((o) => o.status === "absent").length + 2 * rate) / (same.length + 2),
  ];
}

type Model = { w: number[]; b: number; mu: number[]; sd: number[] };
const sigmoid = (z: number) => 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));

export function trainLogistic(X: number[][], y: number[], steps = 300, lr = 0.5, l2 = 0.02): Model {
  const k = X[0].length, n = X.length;
  const mu = Array.from({ length: k }, (_, j) => mean(X.map((r) => r[j]))!);
  const sd = mu.map((m, j) => Math.sqrt(mean(X.map((r) => (r[j] - m) ** 2))!) || 1);
  const Z = X.map((r) => r.map((v, j) => (v - mu[j]) / sd[j]));
  const w = new Array(k).fill(0), p0 = mean(y)!;
  let b = Math.log((p0 + 1e-3) / (1 - p0 + 1e-3));
  for (let s = 0; s < steps; s++) {
    const g = new Array(k).fill(0); let gb = 0;
    for (let i = 0; i < n; i++) {
      const e = sigmoid(Z[i].reduce((a, v, j) => a + v * w[j], b)) - y[i];
      gb += e; for (let j = 0; j < k; j++) g[j] += e * Z[i][j];
    }
    b -= (lr * gb) / n; for (let j = 0; j < k; j++) w[j] -= lr * (g[j] / n + l2 * w[j]);
  }
  return { w, b, mu, sd };
}
export const predict = (m: Model, x: number[]) => sigmoid(x.reduce((a, v, j) => a + ((v - m.mu[j]) / m.sd[j]) * m.w[j], m.b));

export type Risk = { method: "model" | "average"; reason?: "few" | "no-gain"; samples: number; error?: number; baseError?: number; probability: Map<string, number> };

export function absenceRisk(obs: Obs[], students: string[], nextWeekday: (student: string) => number): Risk {
  const sorted = [...obs].sort((a, b) => a.at - b.at);
  const by = groupBy(sorted, (o) => o.student);
  const base = sorted.length ? sorted.filter((o) => o.status === "absent").length / sorted.length : 0;
  const average = (reason: Risk["reason"], extra = {}): Risk => ({
    method: "average", reason, samples: sorted.length, ...extra,
    probability: new Map(students.map((s) => [s, features(by.get(s) ?? [], -1, base)[0]])),
  });

  // Hold out the most recent quarter of lectures: predicting the past from the future would flatter the model.
  const times = [...new Set(sorted.map((o) => o.at))];
  const cut = times[Math.floor(times.length * 0.75)];
  const earlier = sorted.filter((o) => o.at < cut);
  const base0 = earlier.length ? earlier.filter((o) => o.status === "absent").length / earlier.length : 0;
  const rows = (b: number) => [...by.values()].flatMap((h) => h.map((o, i) => ({ at: o.at, x: features(h.slice(0, i), o.weekday, b), y: o.status === "absent" ? 1 : 0 })));
  const R = rows(base0), tr = R.filter((r) => r.at < cut), te = R.filter((r) => r.at >= cut);
  const positives = tr.filter((r) => r.y).length;
  if (times.length < 6 || tr.length < 40 || te.length < 10 || positives < 5 || tr.length - positives < 5) return average("few");

  const m = trainLogistic(tr.map((r) => r.x), tr.map((r) => r.y));
  const error = mean(te.map((r) => (predict(m, r.x) - r.y) ** 2))!, baseError = mean(te.map((r) => (base0 - r.y) ** 2))!;
  if (error >= baseError) return average("no-gain", { error, baseError });
  const full = rows(base), final = trainLogistic(full.map((r) => r.x), full.map((r) => r.y));
  return { method: "model", samples: sorted.length, error, baseError, probability: new Map(students.map((s) => [s, predict(final, features(by.get(s) ?? [], nextWeekday(s), base))])) };
}

// -------------------------------------------------------------- grade forecast
function ridge(X: number[][], y: number[], l = 0.05) {
  const A = X.map((r) => [1, ...r]), k = A[0].length;
  const M = Array.from({ length: k }, (_, i) => [...Array.from({ length: k }, (_, j) => A.reduce((s, r) => s + r[i] * r[j], 0) + (i === j && i ? l : 0)), A.reduce((s, r, n) => s + r[i] * y[n], 0)]);
  for (let i = 0; i < k; i++) {
    let p = i; for (let r = i + 1; r < k; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r;
    [M[i], M[p]] = [M[p], M[i]];
    if (Math.abs(M[i][i]) < 1e-12) return null;
    for (let r = 0; r < k; r++) if (r !== i) { const f = M[r][i] / M[i][i]; for (let c = i; c <= k; c++) M[r][c] -= f * M[i][c]; }
  }
  const w = M.map((r, i) => r[k] / r[i]);
  return (x: number[]) => Math.max(0, Math.min(1, w[0] + x.reduce((s, v, j) => s + v * w[j + 1], 0)));
}

export type Forecast = { ok: boolean; reason?: "few" | "no-gain"; samples: number; mae?: number; baseMae?: number; grade: Map<string, number> };

/** Forecasts a grade ratio (0..1) from attendance, checked by leave-one-out before it is shown. */
export function gradeForecast(rows: { student: string; x: number[]; grade: number | null }[]): Forecast {
  const known = rows.filter((r): r is typeof r & { grade: number } => r.grade != null);
  const none = (reason: Forecast["reason"], extra = {}): Forecast => ({ ok: false, reason, samples: known.length, grade: new Map(), ...extra });
  if (known.length < 8) return none("few");
  let e = 0, e0 = 0;
  for (let i = 0; i < known.length; i++) {
    const rest = known.filter((_, j) => j !== i), f = ridge(rest.map((r) => r.x), rest.map((r) => r.grade));
    if (!f) return none("few");
    e += Math.abs(f(known[i].x) - known[i].grade); e0 += Math.abs(mean(rest.map((r) => r.grade))! - known[i].grade);
  }
  const mae = e / known.length, baseMae = e0 / known.length;
  if (mae >= baseMae) return none("no-gain", { mae, baseMae });
  const f = ridge(known.map((r) => r.x), known.map((r) => r.grade))!;
  return { ok: true, samples: known.length, mae, baseMae, grade: new Map(rows.map((r) => [r.student, f(r.x)])) };
}
