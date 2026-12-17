# ServicePulse

A local service operations dashboard for reviewing usage, reliability and recorded cost. Built with Next.js App Router, JavaScript, React, Tailwind CSS, Recharts, Zod, Vitest and Lucide React.

## Run locally

Use Node.js 22 or newer and npm.

```sh
npm ci
npm run dev
```

Open http://localhost:3000. After installing dependencies, `npm run dev` starts the application with one command. No environment variables, database or credentials are required.

For a production check, run `npm run build` followed by `npm start`. Run tests with `npm test`.

## How it works

- `data/service-usage.json` is an unchanged copy of the supplied dataset.
- `lib/usage.js` contains validation, cleaning, metric aggregation and degradation detection. JSDoc describes the record shape and key utilities.
- `app/api/usage/route.js` reads the local file and returns `{ records, quality }` from GET `/api/usage`. A file or JSON failure returns HTTP 500.
- `app/dashboard.js` fetches the API and renders the filters, KPIs, trends, watch panel, sortable table and quality report. All operational metrics use the same filtered records.
- `app/globals.css` contains the responsive styles and Tailwind directives. Tailwind and PostCSS are configured at the project root.
- `tests/usage.test.js` covers cleaning, aggregation, coverage and alert logic, including checks against the supplied dataset.

## Cleaning decisions

1. Validate dates, required identifiers, nonnegative integer counts, error counts no greater than requests, and nullable nonnegative latency using Zod. Reject invalid rows and record their reasons.
2. Remove exact duplicates across the seven supplied fields before normalizing identifiers. The October 12 payments duplicate is removed once.
3. Trim and lowercase service identifiers. Treat date, normalized service and region as the record identity.
4. Quarantine every remaining record sharing an identity with another record. The two October 19 payments records conflict after normalization. Both are excluded because their intended values cannot be determined.
5. Keep missing latency as null. Do not interpolate or substitute zero.
6. Replace a negative or missing cost with null in the cleaned output and exclude it from cost totals. Retain the record's other metrics. The October 9 search cost is negative, so cost coverage is incomplete.
7. Sort usable records by date, service and region. Quality metadata reports source date inversions and cleaning issues.

The source file is never rewritten. The quality report describes the full dataset regardless of the dashboard filters.

## Calculations and reporting periods

- Requests and errors are sums of usable records.
- Weighted error rate is `sum(errors) / sum(requests) * 100`. A zero denominator yields an unavailable value.
- Recorded cost sums valid costs in integer cents. A selection without valid cost has an unavailable cost. Coverage is shown as valid records out of selected records.
- Mean daily p95 first averages available p95 observations within each calendar day, then averages those daily means. It is a summary of recorded p95 values and cannot establish a true aggregate p95.
- The default period ends on the latest usable dataset date. Presets count backward in calendar days. Custom ranges are inclusive and use UTC calendar dates.
- Charts leave missing days as gaps. Missing latency, cost and rates are displayed as an em dash where applicable.

## Degradation detection

For each service, compare the seven calendar days ending on the selected end date with the seven immediately preceding them. Only records inside the selected reporting range are eligible.

The defaults in `DEFAULT_THRESHOLDS` in `lib/usage.js` require both the absolute and relative increase:

| Signal | Absolute increase | Relative increase |
| --- | --- | --- |
| Weighted error rate | 0.5 percentage points | 50% |
| Mean daily p95 | 100 ms | 25% |

At least five distinct valid days per window are required for each signal. Error-rate days need positive total requests. Latency days need at least one non-null p95. A zero baseline uses the absolute threshold alone. A service is degraded if either evaluated signal breaches its thresholds. It is marked insufficient when neither signal can be evaluated. A stable status with one unavailable signal includes a coverage note.

Thresholds can be changed in the defaults or supplied to `detectDegradation`. The minimum coverage cannot fall below five days.

## Verification

```sh
npm test
npm run build
```

The full dataset produces 241 raw records, 238 usable records, 44,133,921 requests, 167,073 errors, approximately 0.37856% weighted error rate and $16,616.27 valid recorded cost. The alert engine detects search deterioration from the data.

## Limitations

- Data is a local snapshot. The API reads and cleans the file on each request.
- A record's p95 cannot be combined into an exact cross-service or cross-day p95.
- Quarantining conflicts reduces coverage. The dashboard cannot recover the missing values.
- Cost totals assume USD amounts recorded to cents. Cost coverage can differ across services.
- Thresholds are fixed operational heuristics. No statistical significance or traffic seasonality is modeled.

## Future improvement

Collect latency histograms per service and region. Merging histogram buckets would support a meaningful aggregate p95 and more reliable comparisons across traffic mixes.
