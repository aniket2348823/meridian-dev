---
name: load-and-stress-testing
description: "Design and execute load, stress, soak, spike, and chaos tests with k6 or Artillery to validate p95/p99 SLOs, connection pools, and graceful degradation."
metadata:
  origin: principal-engineering-playbook
---

# Load, Stress & Chaos Testing

Unit and E2E tests verify correctness at `1` concurrent user; production failures happen at `500` concurrent users when DB connection pools saturate, event loops block, or memory leaks surface after 2 hours.

## Test Profiles (Pick the Right One)

| Profile | Traffic Shape | What It Catches |
|---|---|---|
| **Load** | Ramp to expected peak RPS, hold 10–15m | p95/p99 SLO violations, missing indexes, N+1 queries |
| **Stress** | Step above peak until error rate >1% or p99 >2x SLO | Exact breaking point, connection-pool exhaustion, OOM |
| **Spike** | Instant 5x–10x jump for 1–2m | Cold starts, cache stampedes, autoscaler lag, queue backpressure |
| **Soak / Endurance** | Moderate load for 2–8h | Memory leaks, unclosed sockets/file descriptors, WAL/disk growth |
| **Chaos / Fault Injection** | Inject 500ms upstream latency, 5% 503s, Redis/replica drop | Missing timeouts, retry storms, cascading failures |

## Production `k6` Script Template (With Hard SLO Thresholds)

```javascript
import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  stages: [
    { duration: '2m', target: 50 },   // warm-up
    { duration: '5m', target: 200 },  // peak load
    { duration: '2m', target: 400 },  // stress beyond peak
    { duration: '1m', target: 0 },    // cool-down
  ],
  thresholds: {
    http_req_failed: ['rate<0.005'],        // <0.5% errors
    http_req_duration: ['p(95)<250', 'p(99)<600'],
  },
};

export default function () {
  const res = http.get(`${__ENV.BASE_URL}/api/v1/items?limit=20`, {
    headers: { Authorization: `Bearer ${__ENV.TEST_TOKEN}` },
    timeout: '5s',
  });
  check(res, { 'status 200': (r) => r.status === 200 });
  sleep(0.2);
}
```

## Bottleneck Diagnosis Order

1. **Client generator check**: Ensure load generator CPU/ephemeral ports aren't the bottleneck before blaming the server.
2. **DB connections & locks**: Check `pg_stat_activity` (`wait_event_type`, `idle in transaction`, pool saturation).
3. **App runtime**: Inspect event-loop lag (Node), GIL/worker saturation (Python), GC pauses, and heap growth.
4. **Downstream dependencies**: Verify outbound timeouts, circuit breakers, and singleflight cache stampede guards hold under spike/chaos tests.

## Guardrails

- **NEVER run load or chaos tests against production** without explicit written authorization and isolated synthetic test accounts.
- Always run against production-sized synthetic data (100 rows hides sequential scans that fail at 10M rows).
- Capture exact `k6` summary metrics (`rps`, `p50`, `p95`, `p99`, `error_rate`, `max_rss`) before and after optimizations.
