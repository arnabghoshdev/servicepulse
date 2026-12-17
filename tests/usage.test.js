import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { cleanUsage, detectDegradation, shiftDate, summarize } from '../lib/usage.js';

const row = (overrides = {}) => ({
  date: '2026-10-01', service: 'api', region: 'us-east-1',
  requests: 100, errors: 1, p95_ms: 100, cost_usd: 2, ...overrides,
});
const source = JSON.parse(readFileSync(new URL('../data/service-usage.json', import.meta.url), 'utf8').replace(/^\uFEFF/, ''));

describe('cleanUsage', () => {
  it('removes exact duplicates before checking normalized identities', () => {
    const input = [row(), row()];
    const { records, quality } = cleanUsage(input);
    expect(records).toHaveLength(1);
    expect(quality.duplicateCount).toBe(1);
    expect(quality.conflictCount).toBe(0);
    expect(input).toEqual([row(), row()]);
  });
  it('quarantines every conflicting record after normalizing names', () => {
    const { records, quality } = cleanUsage([row(), row({ service: ' API ', requests: 200 })]);
    expect(records).toHaveLength(0);
    expect(quality.conflictCount).toBe(2);
    expect(quality.conflicts[0]).toMatchObject({ service: 'api', count: 2 });
  });
  it('keeps regions separate and sorts dates', () => {
    const { records } = cleanUsage([row({ date: '2026-10-03' }), row(), row({ region: 'eu-west-1' })]);
    expect(records.map((r) => r.date)).toEqual(['2026-10-01', '2026-10-01', '2026-10-03']);
  });
  it('preserves null latency and excludes invalid cost without discarding other fields', () => {
    const { records, quality } = cleanUsage([row({ p95_ms: null, cost_usd: -5 })]);
    expect(records[0]).toMatchObject({ p95_ms: null, cost_usd: null, requests: 100 });
    expect(quality.missingLatencyCount).toBe(1);
    expect(quality.invalidCostCount).toBe(1);
    expect(summarize(records).cost).toBeNull();
    expect(summarize(records).meanDailyP95).toBeNull();
  });
  it('rejects invalid dates and impossible error counts', () => {
    const { records, quality } = cleanUsage([row({ date: '2026-02-30' }), row({ errors: 101 })]);
    expect(records).toHaveLength(0);
    expect(quality.invalidCount).toBe(2);
  });
  it('matches the supplied dataset totals', () => {
    const { records, quality } = cleanUsage(source);
    expect(quality).toMatchObject({ rawCount: 241, usableCount: 238, duplicateCount: 1,
      conflictCount: 2, missingLatencyCount: 2, invalidCostCount: 1 });
    const totals = summarize(records);
    expect(totals).toMatchObject({ requests: 44133921, errors: 167073, cost: 16616.27 });
    expect(totals.errorRate).toBeCloseTo(0.37856, 5);
  });
});

describe('summarize', () => {
  it('weights errors by requests and handles zero denominators', () => {
    expect(summarize([row({ requests: 10, errors: 1 }), row({ requests: 990, errors: 1 })]).errorRate).toBe(0.2);
    expect(summarize([row({ requests: 0, errors: 0 })]).errorRate).toBeNull();
    expect(summarize([]).cost).toBeNull();
  });
  it('averages available daily means without treating null as zero', () => {
    const result = summarize([row({ p95_ms: 100 }), row({ p95_ms: 300 }),
      row({ date: '2026-10-02', p95_ms: 400 }), row({ date: '2026-10-03', p95_ms: null })]);
    expect(result.meanDailyP95).toBe(300);
    expect(result.latencyDays).toBe(2);
  });
});

describe('detectDegradation', () => {
  const days = (count = 14) => Array.from({ length: count }, (_, i) => row({
    date: shiftDate('2026-10-01', i), errors: i < 7 ? 1 : 3, p95_ms: i < 7 ? 100 : 250,
  }));
  it('detects changes in both signals using calendar windows', () => {
    const result = detectDegradation(days(), '2026-10-01', '2026-10-14');
    expect(result.status).toBe('degraded');
    expect(result.error).toMatchObject({ status: 'degraded', delta: 2 });
    expect(result.latency).toMatchObject({ status: 'degraded', delta: 150 });
    expect(result.previousStart).toBe('2026-10-01');
    expect(result.recentStart).toBe('2026-10-08');
  });
  it('requires five distinct valid days per signal in each window', () => {
    const rows = days().map((r, i) => i < 3 ? { ...r, p95_ms: null, requests: 0, errors: 0 } : r);
    const result = detectDegradation([...rows, rows[3]], '2026-10-01', '2026-10-14');
    expect(result.status).toBe('insufficient');
    expect(result.error.status).toBe('insufficient');
    expect(result.latency.status).toBe('insufficient');
  });
  it('handles zero baselines using absolute thresholds', () => {
    const rows = days().map((r, i) => ({ ...r, errors: i < 7 ? 0 : 1 }));
    expect(detectDegradation(rows, '2026-10-01', '2026-10-14').error.status).toBe('degraded');
  });
  it('honors configured thresholds and selected range', () => {
    expect(detectDegradation(days(), '2026-10-01', '2026-10-14', {
      minDays: 5, errorPoints: 10, errorRelative: 1, latencyMs: 1000, latencyRelative: 1,
    }).status).toBe('stable');
    expect(detectDegradation(days(), '2026-10-08', '2026-10-14').status).toBe('insufficient');
  });
  it('detects deterioration in the supplied data dynamically', () => {
    const { records } = cleanUsage(source);
    const names = [...new Set(records.map((r) => r.service))];
    const degraded = names.filter((name) => detectDegradation(
      records.filter((r) => r.service === name), '2026-10-01', '2026-10-30',
    ).status === 'degraded');
    expect(degraded).toContain('search');
  });
});
