---
name: distributed-resilience
description: "Production patterns for idempotency keys, transactional outbox, optimistic/advisory locking, cache stampede guards, rate limits, and SIGTERM drain."
metadata:
  origin: principal-engineering-playbook
---

# Distributed Resilience Patterns

Network calls time out after succeeding, webhooks deliver twice out of order, hot cache keys expire under 10k RPS, and orchestrators send `SIGTERM` mid-request. This playbook enforces concrete, verifiable defenses against distributed failure modes.

## When to Activate

- Implementing payment/billing mutations, inventory/balance decrements, or state-machine transitions
- Building webhook consumers, async job workers, event publishers, or cron/scheduler tasks
- Adding Redis/in-memory caching on hot endpoints or external HTTP client calls
- Designing rate limiting, backpressure, circuit breakers, or container shutdown hooks

## 1. Idempotency Keys (Eliminate Double-Charge / Duplicate Writes)

Every non-idempotent mutation (`POST /charges`, `POST /orders`, webhook handlers) must accept or derive an idempotency key and persist it **inside the same database transaction** as the state mutation.

```sql
CREATE TABLE idempotency_keys (
  key TEXT NOT NULL,
  scope TEXT NOT NULL,          -- e.g. tenant_id or webhook provider
  request_hash TEXT NOT NULL,   -- SHA-256 of canonical payload
  status TEXT NOT NULL,         -- 'in_progress' | 'completed'
  response_code INT,
  response_body JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (scope, key)
);
```

Rules:
- Use `INSERT ... ON CONFLICT (scope, key) DO NOTHING RETURNING *`.
- If a row already exists and `request_hash` differs → return **`409 Conflict` / `422`** (never silently replay a mismatched payload).
- If `status = 'in_progress'` → return `409 Conflict` with `Retry-After` (prevents concurrent duplicate execution).
- If `status = 'completed'` → replay exact stored `response_code` and `response_body`.
- Always verify webhook signatures over the **raw request body** with constant-time comparison before touching the DB.

## 2. Transactional Outbox (Atomic DB Write + Event Publish)

**Anti-pattern**: `await db.orders.create(...)` followed by `await queue.publish(...)`. If the process crashes between the two calls, the event is lost forever; if the DB rolls back after publishing, consumers receive a phantom event.

**Correct pattern**: Write the domain row and an `outbox_events` row in **one ACID transaction**, then relay asynchronously with `FOR UPDATE SKIP LOCKED`:

```sql
-- Inside the same transaction as the domain write:
INSERT INTO outbox_events (id, aggregate_id, event_type, payload)
VALUES ($1, $2, 'order.paid', $3);

-- Outbox relay worker (safe for N concurrent worker replicas):
WITH batch AS (
  SELECT id FROM outbox_events
  WHERE published_at IS NULL AND next_attempt_at <= now()
  ORDER BY created_at
  LIMIT 50
  FOR UPDATE SKIP LOCKED
)
UPDATE outbox_events o
SET attempts = attempts + 1, next_attempt_at = now() + interval '30 seconds'
FROM batch b
WHERE o.id = b.id
RETURNING o.*;
```

Mark `published_at = now()` after broker ack. Consumers remain idempotent via `event_id` deduplication (`at-least-once` delivery).

## 3. Concurrency & Locking (Prevent Lost Updates & Double-Spend)

Pick the lightest mechanism that preserves the invariant:

| Problem | Pattern | SQL / Mechanism |
|---|---|---|
| Concurrent profile/doc edits | Optimistic concurrency (`version`) | `UPDATE items SET data=$1, version=version+1 WHERE id=$2 AND version=$3` (0 rows → `409`) |
| Balance / quota / inventory debit | Atomic conditional update | `UPDATE accounts SET balance = balance - $1 WHERE id=$2 AND balance >= $1 RETURNING balance` |
| Multi-row transfer / state transition | Pessimistic row lock (sorted order!) | `SELECT ... FROM accounts WHERE id IN ($1, $2) ORDER BY id FOR UPDATE` (sorted order prevents deadlocks) |
| Singleton cron / leader job | Transaction-scoped advisory lock | `SELECT pg_try_advisory_xact_lock(hashtext('nightly-billing'))` |

Never hold a database transaction open across an external HTTP call — reserve/mark `pending` in TX 1, call external API with idempotency key, then finalize in TX 2.

## 4. Outbound Calls: Timeouts, Bounded Retries, Jitter & Circuit Breakers

Every outbound HTTP/RPC/DB call **must** configure explicit budgets:

```typescript
async function fetchWithRetry(url: string, init: RequestInit, maxAttempts = 3): Promise<Response> {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(5_000) });
    const retryable = res.status === 429 || res.status >= 500;
    if (!retryable || attempt === maxAttempts) return res;
    const retryAfterMs = Number(res.headers.get("retry-after")) * 1000;
    const backoff = Math.min(8_000, 200 * 2 ** (attempt - 1));
    const jitter = Math.floor(Math.random() * backoff); // full jitter prevents thundering herd
    await new Promise(r => setTimeout(r, retryAfterMs || jitter));
  }
  throw new Error("unreachable");
}
```

- **Never retry non-idempotent POSTs** unless the upstream supports an explicit `Idempotency-Key` header.
- **Total deadline > sum of attempt timeouts**: propagate an outer `AbortSignal` / `context.Context` deadline across hops.
- **Circuit breaker**: Trip open after consecutive upstream failures (e.g., >50% errors over 20 requests), fail fast for 15–30s, then probe half-open with 1 request.

## 5. Cache Stampede (Thundering Herd) Protection

When a hot key expires, 500 concurrent requests can hammer the primary DB simultaneously:
1. **In-process singleflight**: Deduplicate concurrent fetches for the same cache key via a `Map<string, Promise<T>>` (delete entry in `finally`).
2. **Stale-while-revalidate / probabilistic early refresh**: Serve slightly stale value while 1 background worker refreshes before hard TTL expiry.
3. **Negative caching (short TTL 10–30s)**: Cache explicit "not found" sentinels to block DB-penetration attacks on nonexistent IDs.
4. **TTL jitter**: Add `±10%` random jitter to cache TTLs so batch-loaded keys do not expire together.

## 6. Rate Limiting & Graceful Shutdown (`SIGTERM`)

- **Rate limiting**: Apply per-tenant/IP token-bucket or sliding-window limits in Redis (Lua atomic script) and always return `429 Too Many Requests` with `Retry-After` and `X-RateLimit-Remaining`.
- **Graceful shutdown**:
  1. On `SIGTERM` / `SIGINT`, flip `/readyz` to `503` immediately (keep `/livez` `200`) so the load balancer drains new traffic.
  2. Stop accepting new HTTP connections (`server.close()`) and stop dequeuing new background jobs.
  3. Wait up to a bounded grace window (e.g. `25s`, strictly less than K8s `terminationGracePeriodSeconds: 30s`) for in-flight requests/jobs to finish.
  4. Close DB pools and Redis clients cleanly; force `process.exit(1)` if grace timer expires.

## 7. Verification Checklist

- [ ] Concurrent duplicate requests with the same idempotency key tested (exactly 1 side effect, 2 identical responses).
- [ ] Every external `fetch`/SDK call has a finite timeout and bounded jittered retries.
- [ ] No DB transaction wraps an external network call.
- [ ] `SIGTERM` handler drains in-flight work and closes pools within the orchestrator grace period.
