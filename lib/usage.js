import { z } from 'zod';

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(
  (value) => !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value,
  'Invalid calendar date',
);

export const usageSchema = z.object({
  date: dateSchema,
  service: z.string().trim().min(1),
  region: z.string().min(1),
  requests: z.number().int().nonnegative(),
  errors: z.number().int().nonnegative(),
  p95_ms: z.number().nonnegative().nullable(),
  cost_usd: z.number().nullable(),
}).refine((row) => row.errors <= row.requests, 'Errors exceed requests');

/** @typedef {{date:string, service:string, region:string, requests:number, errors:number, p95_ms:number|null, cost_usd:number|null}} UsageRecord */

/**
 * Clean records without modifying the input. Identity is date, service and region.
 * @param {unknown[]} raw
 */
export function cleanUsage(raw) {
  const quality = {
    rawCount: raw.length, usableCount: 0, duplicateCount: 0, invalidCount: 0,
    conflictCount: 0, conflicts: [], missingLatencyCount: 0, invalidCostCount: 0,
    normalizedCount: 0, outOfOrderCount: 0, invalidRows: [], costIssues: [], latencyIssues: [],
  };
  const seen = new Set();
  const groups = new Map();
  let previousDate = null;
  raw.forEach((input, index) => {
    const parsed = usageSchema.safeParse(input);
    if (!parsed.success) {
      quality.invalidCount++;
      quality.invalidRows.push({ row: index + 1, reason: parsed.error.issues[0].message });
      return;
    }
    if (previousDate !== null && parsed.data.date < previousDate) quality.outOfOrderCount++;
    previousDate = parsed.data.date;
    // Compare original field values before normalizing service identifiers.
    const signature = JSON.stringify(['date', 'service', 'region', 'requests', 'errors', 'p95_ms', 'cost_usd'].map((key) => input[key]));
    if (seen.has(signature)) { quality.duplicateCount++; return; }
    seen.add(signature);
    const row = parsed.data;
    const service = row.service.toLowerCase();
    if (service !== input.service) quality.normalizedCount++;
    const normalized = { ...row, service };
    const key = JSON.stringify([row.date, service, row.region]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(normalized);
  });
  const records = [];
  for (const rows of groups.values()) {
    if (rows.length > 1) {
      quality.conflictCount += rows.length;
      const { date, service, region } = rows[0];
      quality.conflicts.push({ date, service, region, count: rows.length });
      continue;
    }
    const row = rows[0];
    if (row.p95_ms === null) {
      quality.missingLatencyCount++;
      quality.latencyIssues.push({ date: row.date, service: row.service, region: row.region });
    }
    if (row.cost_usd === null || row.cost_usd < 0) {
      quality.invalidCostCount++;
      quality.costIssues.push({ date: row.date, service: row.service, region: row.region, value: row.cost_usd });
      records.push({ ...row, cost_usd: null });
    } else records.push(row);
  }
  records.sort((a, b) => a.date.localeCompare(b.date) || a.service.localeCompare(b.service) || a.region.localeCompare(b.region));
  quality.usableCount = records.length;
  return { records, quality };
}

/**
 * Return weighted metrics. Null means the denominator or observations are absent.
 * @param {UsageRecord[]} records
 */
export function summarize(records) {
  let requests = 0, errors = 0, cents = 0, costCount = 0;
  const dailyLatency = new Map();
  for (const row of records) {
    requests += row.requests;
    errors += row.errors;
    if (row.cost_usd !== null && row.cost_usd >= 0) {
      cents += Math.round(row.cost_usd * 100);
      costCount++;
    }
    if (row.p95_ms !== null) {
      const day = dailyLatency.get(row.date) ?? [];
      day.push(row.p95_ms);
      dailyLatency.set(row.date, day);
    }
  }
  const dailyMeans = [...dailyLatency.values()].map((values) => values.reduce((a, b) => a + b, 0) / values.length);
  return {
    requests, errors, errorRate: requests ? errors / requests * 100 : null,
    cost: costCount ? cents / 100 : null, costCount,
    meanDailyP95: dailyMeans.length ? dailyMeans.reduce((a, b) => a + b, 0) / dailyMeans.length : null,
    latencyDays: dailyMeans.length,
  };
}

export const DEFAULT_THRESHOLDS = Object.freeze({
  minDays: 5, errorPoints: 0.5, errorRelative: 0.5, latencyMs: 100, latencyRelative: 0.25,
});

export function shiftDate(date, days) {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Compare two seven-calendar-day windows ending at the selected endpoint.
 * @param {UsageRecord[]} records
 * @param {string} start Inclusive reporting start, YYYY-MM-DD
 * @param {string} end Inclusive reporting end, YYYY-MM-DD
 * @param {typeof DEFAULT_THRESHOLDS} thresholds
 */
export function detectDegradation(records, start, end, thresholds = DEFAULT_THRESHOLDS) {
  const recentStart = shiftDate(end, -6);
  const previousStart = shiftDate(end, -13);
  const previousEnd = shiftDate(end, -7);
  const selected = records.filter((r) => r.date >= start && r.date <= end);
  const previous = selected.filter((r) => r.date >= previousStart && r.date <= previousEnd);
  const recent = selected.filter((r) => r.date >= recentStart);
  // A day with zero requests cannot supply an error rate.
  // Aggregate daily counts first, so a zero-request record can coexist with valid records.
  const dayCounts = (rows) => {
    const days = new Map();
    for (const r of rows) days.set(r.date, (days.get(r.date) ?? 0) + r.requests);
    return [...days.values()].filter((n) => n > 0).length;
  };
  const before = summarize(previous), after = summarize(recent);
  function signal(a, b, daysA, daysB, absolute, relative) {
    const minDays = Math.max(5, thresholds.minDays);
    if (daysA < minDays || daysB < minDays || a === null || b === null)
      return { status: 'insufficient', before: a, after: b, delta: null };
    const delta = b - a;
    const degraded = delta >= absolute && (a === 0 || delta / a >= relative);
    return { status: degraded ? 'degraded' : 'stable', before: a, after: b, delta };
  }
  const error = signal(before.errorRate, after.errorRate, dayCounts(previous), dayCounts(recent), thresholds.errorPoints, thresholds.errorRelative);
  const latency = signal(before.meanDailyP95, after.meanDailyP95, before.latencyDays, after.latencyDays, thresholds.latencyMs, thresholds.latencyRelative);
  const status = [error, latency].some((s) => s.status === 'degraded') ? 'degraded'
    : [error, latency].every((s) => s.status === 'insufficient') ? 'insufficient' : 'stable';
  return { status, error, latency, previousStart, previousEnd, recentStart, end };
}
