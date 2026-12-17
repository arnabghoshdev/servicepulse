'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Activity, AlertTriangle, ArrowDownUp, BarChart3, CalendarDays, Check, ChevronDown,
  CircleDollarSign, Database, FileWarning, Gauge, Layers3, LayoutDashboard,
  ListFilter, Radio, RefreshCw, ShieldCheck, TrendingUp, Workflow,
} from 'lucide-react';
import {
  Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { detectDegradation, shiftDate, summarize } from '../lib/usage.js';

const number = new Intl.NumberFormat('en-US');
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const fmt = (n) => n == null ? '—' : number.format(n);
const percent = (n) => n == null ? '—' : n.toFixed(3) + '%';
const latency = (n) => n == null ? '—' : number.format(Math.round(n)) + ' ms';
const currency = (n) => n == null ? '—' : money.format(n);
const dateLabel = (date, year = false) => date ? new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC',
}).format(new Date(date + 'T00:00:00Z')) : '—';
const rangeLabel = (start, end) => dateLabel(start) + ' – ' + dateLabel(end, true);
const chartMetrics = {
  requests: { label: 'Requests', format: fmt, axis: (v) => compact.format(v) },
  errorRate: { label: 'Error rate', format: percent, axis: (v) => v.toFixed(1) + '%' },
  meanDailyP95: { label: 'Latency', format: latency, axis: (v) => compact.format(v) + ' ms' },
};

function Sidebar({ start, end, serviceCount, active, setActive }) {
  const items = [
    ['overview', 'Overview', LayoutDashboard],
    ['services', 'Services', Layers3],
    ['quality', 'Data quality', FileWarning],
  ];
  return <aside className="sidebar">
    <div className="brand"><span className="brand-mark"><Activity size={23} strokeWidth={2.5} /></span>
      <div><strong>ServicePulse</strong><small>Operations console</small></div>
    </div>
    <div className="nav-caption">WORKSPACE</div>
    <nav aria-label="Dashboard sections" className="side-nav">
      {items.map(([id, label, Icon]) => <a key={id} href={'#' + id} aria-label={label}
        className={active === id ? 'nav-active' : ''} onClick={() => setActive(id)}>
        <Icon size={19} strokeWidth={1.8} /><span>{label}</span>
      </a>)}
    </nav>
    <div className="side-bottom">
      <div className="side-source"><div className="source-icon"><Database size={17} /></div>
        <div><strong>Dataset snapshot</strong><small>Local usage data</small></div></div>
      <div className="source-line" />
      <div className="source-detail"><span>Coverage</span><b>{start ? rangeLabel(start, end) : 'Loading'}</b></div>
      <div className="source-detail"><span>Services</span><b>{serviceCount || '—'}</b></div>
    </div>
  </aside>;
}

function KpiCard({ title, value, detail, icon: Icon, tone }) {
  return <article className="kpi-card">
    <div className="kpi-top"><span className="kpi-label">{title}</span>
      <span className={'kpi-icon ' + tone}><Icon size={20} strokeWidth={1.9} /></span></div>
    <div className="kpi-value">{value}</div><div className="kpi-detail">{detail}</div>
  </article>;
}

function TrendChart({ records, start, end }) {
  const [metric, setMetric] = useState('requests');
  const data = useMemo(() => {
    const days = new Map();
    for (const row of records) {
      if (!days.has(row.date)) days.set(row.date, []);
      days.get(row.date).push(row);
    }
    // Include missing dates as null so gaps remain visible.
    const result = [];
    for (let d = start; d <= end && result.length < 3660; d = shiftDate(d, 1)) {
      const rows = days.get(d);
      result.push({ date: d, ...(rows ? summarize(rows) : { requests: null, errorRate: null, meanDailyP95: null }) });
    }
    return result;
  }, [records, start, end]);
  return <section className="panel trend-panel" aria-labelledby="trend-title">
    <div className="panel-heading"><div><div className="section-kicker"><BarChart3 size={15} /> TRENDS</div>
      <h2 id="trend-title">Daily usage trend</h2><p>Daily observations for the selected services</p></div></div>
    <div className="metric-tabs" aria-label="Chart metric">
      {Object.entries(chartMetrics).map(([key, item]) => <button type="button" key={key}
        aria-pressed={metric === key} className={metric === key ? 'selected' : ''} onClick={() => setMetric(key)}>{item.label}</button>)}
    </div>
    <div className="chart-wrap">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 12, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid stroke="#e5e9ef" strokeDasharray="3 4" vertical={false} />
          <XAxis dataKey="date" tickFormatter={(v) => dateLabel(v)} tick={{ fontSize: 11, fill: '#596779' }}
            axisLine={false} tickLine={false} minTickGap={28} />
          <YAxis tickFormatter={chartMetrics[metric].axis} tick={{ fontSize: 11, fill: '#596779' }}
            axisLine={false} tickLine={false} width={65} />
          <Tooltip labelFormatter={(v) => dateLabel(v, true)} formatter={(v) => [chartMetrics[metric].format(v), chartMetrics[metric].label]}
            contentStyle={{ borderRadius: 9, border: '1px solid #dce2e9', fontSize: 12 }} />
          <Area type="linear" dataKey={metric} stroke="#087f77" strokeWidth={2.4} fill="#ccebe6"
            fillOpacity={0.65} connectNulls={false} isAnimationActive={false} dot={false} activeDot={{ r: 4 }} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
    {metric === 'meanDailyP95' && <p className="chart-note">Mean of available daily p95 values. Missing observations are shown as gaps.</p>}
  </section>;
}

function WatchPanel({ services }) {
  const alerts = services.filter((s) => s.alert.status === 'degraded');
  const unknown = services.filter((s) => s.alert.status === 'insufficient').length;
  const sample = services[0]?.alert;
  return <section className="panel watch-panel" aria-labelledby="watch-title">
    <div className="section-kicker amber-text"><Radio size={15} /> MONITORING</div>
    <h2 id="watch-title">Degradation watch</h2>
    <p className="panel-description">Latest 7 days vs. prior 7 days</p>
    <div className="watch-summary"><span className="watch-icon"><AlertTriangle size={19} /></span>
      <div><strong>{alerts.length} {alerts.length === 1 ? 'service needs' : 'services need'} attention</strong>
        <small>{sample ? rangeLabel(sample.recentStart, sample.end) : 'No services in range'}</small></div></div>
    <div className="watch-list">
      {alerts.map(({ service, alert }) => <div className="watch-item" key={service}>
        <div className="watch-name"><span className="status-dot" />{service}</div>
        <div className="watch-reasons">
          {alert.error.status === 'degraded' && <span>Errors +{alert.error.delta.toFixed(2)} pp</span>}
          {alert.latency.status === 'degraded' && <span>Latency +{latency(alert.latency.delta)}</span>}
        </div>
      </div>)}
      {!alerts.length && <p className="muted">{unknown === services.length && unknown ? 'Insufficient data for comparison.' : 'No threshold breaches in this selection.'}</p>}
      {unknown > 0 && alerts.length > 0 && <p className="muted">{unknown} with insufficient data</p>}
    </div>
    <a className="text-link" href="#services">View service comparison <span aria-hidden="true">→</span></a>
  </section>;
}

function ServiceTable({ services }) {
  const [sort, setSort] = useState({ key: 'requests', direction: -1 });
  const columns = [
    ['service', 'Service'], ['requests', 'Requests'], ['errorRate', 'Error rate'],
    ['meanDailyP95', 'Mean daily p95'], ['cost', 'Recorded cost'], ['status', 'Status'],
  ];
  const sorted = [...services].sort((a, b) => {
    const x = sort.key === 'status' ? a.alert.status : a[sort.key];
    const y = sort.key === 'status' ? b.alert.status : b[sort.key];
    if (x == null) return y == null ? 0 : 1;
    if (y == null) return -1;
    return (typeof x === 'string' ? x.localeCompare(y) : x - y) * sort.direction || a.service.localeCompare(b.service);
  });
  function changeSort(key) {
    setSort((s) => ({ key, direction: s.key === key ? -s.direction : key === 'service' || key === 'status' ? 1 : -1 }));
  }
  const statusLabel = { degraded: 'Degraded', stable: 'Stable', insufficient: 'Insufficient data' };
  return <section className="panel table-panel" id="services">
    <div className="table-heading"><div><div className="section-kicker"><Layers3 size={15} /> BREAKDOWN</div>
      <h2>Service comparison</h2><p>Reliability and cost by service. Select a column to sort.</p></div>
      <span className="count-pill">{services.length} {services.length === 1 ? 'service' : 'services'}</span></div>
    <div className="table-scroll"><table><thead><tr>
      {columns.map(([key, label]) => <th key={key} scope="col" aria-sort={sort.key === key ? sort.direction === 1 ? 'ascending' : 'descending' : 'none'}>
        <button onClick={() => changeSort(key)}>{label}<ArrowDownUp size={13} className={sort.key === key ? 'sort-active' : ''} /></button>
      </th>)}
    </tr></thead><tbody>
      {sorted.map((s) => <tr key={s.service}>
        <th scope="row"><span className="service-name"><span className="service-glyph"><Workflow size={15} /></span>{s.service}</span></th>
        <td>{fmt(s.requests)}</td><td>{percent(s.errorRate)}</td><td>{latency(s.meanDailyP95)}</td>
        <td>{currency(s.cost)}{s.costCount < s.recordCount && <span title="Incomplete recorded cost coverage" className="cost-mark"> *</span>}</td>
        <td><span className={'status ' + s.alert.status}><span />{statusLabel[s.alert.status]}</span>
          {s.alert.status !== 'insufficient' && (s.alert.error.status === 'insufficient' || s.alert.latency.status === 'insufficient') &&
            <small className="signal-note">{s.alert.error.status === 'insufficient' ? 'Error rate' : 'Latency'}: insufficient data</small>}</td>
      </tr>)}
      {!sorted.length && <tr><td colSpan={6} className="empty-cell">No services match this selection.</td></tr>}
    </tbody></table></div>
    <p className="table-foot">Mean daily p95 uses available observations. * Cost coverage is incomplete.</p>
  </section>;
}

function QualityReport({ quality }) {
  return <section className="panel quality-panel" id="quality">
    <details>
      <summary><span className="quality-icon"><ShieldCheck size={21} /></span>
        <span className="quality-title"><strong>Data quality report</strong>
          <small>Full dataset · {quality.duplicateCount + quality.conflictCount + quality.invalidCount} excluded records · {quality.invalidCostCount} incomplete cost</small></span>
        <ChevronDown className="quality-chevron" size={19} />
      </summary>
      <div className="quality-body">
        <div className="quality-stats">
          <span>Raw <b>{fmt(quality.rawCount)}</b></span><span>Usable <b>{fmt(quality.usableCount)}</b></span>
          <span>Duplicates removed <b>{fmt(quality.duplicateCount)}</b></span>
          <span>Conflicts quarantined <b>{fmt(quality.conflictCount)}</b></span>
        </div>
        <ul>
          <li>Service identifiers are trimmed and lowercased. {quality.normalizedCount} {quality.normalizedCount === 1 ? 'record required' : 'records required'} normalization.</li>
          <li>{quality.outOfOrderCount} date order inversions found in the source. Usable records are sorted chronologically.</li>
          {quality.conflicts.map((c) => <li key={c.date + c.service + c.region}>Quarantined {c.count} conflicting records for {c.service}, {c.date}, {c.region}.</li>)}
          <li>{quality.missingLatencyCount} usable records have missing latency. Latency is never interpolated.
            {quality.latencyIssues.map((r) => <span key={r.date + r.service + r.region}> {r.service} on {r.date}.</span>)}</li>
          <li>{quality.invalidCostCount} usable records have invalid or missing cost. Their other metrics are retained and their cost is excluded.
            {quality.costIssues.map((r) => <span key={r.date + r.service + r.region}> {r.service} on {r.date} ({r.value === null ? 'missing' : currency(r.value)}).</span>)}</li>
          {quality.invalidCount > 0 && <li>{quality.invalidCount} records failed validation.</li>}
        </ul>
      </div>
    </details>
  </section>;
}

export default function Dashboard() {
  const [payload, setPayload] = useState(null);
  const [state, setState] = useState('loading');
  const [attempt, setAttempt] = useState(0);
  const [service, setService] = useState('all');
  const [period, setPeriod] = useState('30');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [active, setActive] = useState('overview');
  useEffect(() => {
    const controller = new AbortController();
    setState('loading');
    fetch('/api/usage', { signal: controller.signal }).then((r) => {
      if (!r.ok) throw new Error('Request failed');
      return r.json();
    }).then((data) => { setPayload(data); setState('ready'); })
      .catch((e) => { if (e.name !== 'AbortError') setState('error'); });
    return () => controller.abort();
  }, [attempt]);
  const all = payload?.records ?? [];
  const first = all[0]?.date;
  const last = all.at(-1)?.date;
  const names = useMemo(() => [...new Set(all.map((r) => r.service))].sort(), [all]);
  const start = period === 'custom' ? customStart || first : last ? (shiftDate(last, -(Number(period) - 1)) < first ? first : shiftDate(last, -(Number(period) - 1))) : undefined;
  const end = period === 'custom' ? customEnd || last : last;
  const validRange = Boolean(start && end && start <= end);
  const filtered = useMemo(() => validRange ? all.filter((r) => r.date >= start && r.date <= end && (service === 'all' || r.service === service)) : [], [all, start, end, service, validRange]);
  const totals = useMemo(() => summarize(filtered), [filtered]);
  const services = useMemo(() => {
    const groups = new Map();
    for (const r of filtered) {
      if (!groups.has(r.service)) groups.set(r.service, []);
      groups.get(r.service).push(r);
    }
    return [...groups].map(([name, rows]) => ({
      service: name, ...summarize(rows), recordCount: rows.length, alert: detectDegradation(rows, start, end),
    }));
  }, [filtered, start, end]);
  return <div className="app-shell">
    <Sidebar start={first} end={last} serviceCount={names.length} active={active} setActive={setActive} />
    <main className="main" id="overview">
      <header className="topbar"><div className="breadcrumb"><span>Workspace</span><span className="crumb-sep">/</span><strong>Operations</strong></div>
        <div className="snapshot-pill"><span /> Dataset snapshot</div></header>
      <div className="content">
        <div className="page-heading"><div><div className="eyebrow"><Activity size={15} /> SERVICE OPERATIONS</div>
          <h1>Service overview</h1><p>Monitor usage, reliability and cost across your services.</p></div>
        </div>
        {state === 'loading' && <div className="panel state-box" role="status"><RefreshCw size={21} /> Loading usage data…</div>}
        {state === 'error' && <div className="panel state-box" role="alert"><AlertTriangle size={21} /> Unable to load usage data.
          <button className="retry" onClick={() => setAttempt((a) => a + 1)}>Try again</button></div>}
        {state === 'ready' && <>
          <div className="filter-bar">
            <div className="filter-label"><ListFilter size={17} /> <strong>Report filters</strong></div>
            <div className="filter-controls">
              <label className="select-control"><Layers3 size={16} /><span className="sr-only">Service</span>
                <select value={service} onChange={(e) => setService(e.target.value)}>
                  <option value="all">All services</option>{names.map((n) => <option key={n} value={n}>{n}</option>)}
                </select><ChevronDown size={15} /></label>
              <label className="select-control"><CalendarDays size={16} /><span className="sr-only">Reporting period</span>
                <select value={period} onChange={(e) => {
                  if (e.target.value === 'custom') { setCustomStart(start || ''); setCustomEnd(end || ''); }
                  setPeriod(e.target.value);
                }}>
                  <option value="30">Last 30 days</option><option value="14">Last 14 days</option>
                  <option value="7">Last 7 days</option><option value="custom">Custom range</option>
                </select><ChevronDown size={15} /></label>
            </div>
          </div>
          {period === 'custom' && <div className="custom-range">
            <label>From <input type="date" value={customStart} onChange={(e) => setCustomStart(e.target.value)} /></label>
            <label>To <input type="date" value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} /></label>
          </div>}
          <div className="range-caption"><CalendarDays size={14} /> {validRange ? rangeLabel(start, end) : 'Select a valid date range'}</div>
          {!filtered.length ? <div className="panel state-box" role="status"><Database size={21} />
            {validRange ? 'No usage records match these filters.' : 'The start date must be on or before the end date.'}
            <button className="retry" onClick={() => { setService('all'); setPeriod('30'); }}>Reset filters</button></div> : <>
            <div className="kpi-grid">
              <KpiCard title="Total requests" value={fmt(totals.requests)} detail={'Across ' + services.length + (services.length === 1 ? ' service' : ' services')} icon={Activity} tone="teal" />
              <KpiCard title="Weighted error rate" value={percent(totals.errorRate)} detail={fmt(totals.errors) + ' total errors'} icon={Gauge} tone="amber" />
              <KpiCard title="Recorded cost" value={currency(totals.cost)} detail={totals.costCount + ' of ' + filtered.length + ' records with valid cost'} icon={CircleDollarSign} tone="blue" />
            </div>
            <div className="insights-grid"><TrendChart records={filtered} start={start} end={end} /><WatchPanel services={services} /></div>
            <ServiceTable services={services} />
          </>}
          <QualityReport quality={payload.quality} />
        </>}
        <footer className="page-footer"><Check size={14} /> ServicePulse · Operations analytics</footer>
      </div>
    </main>
  </div>;
}
