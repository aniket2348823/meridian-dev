---
name: api-backward-compatibility
description: "Prevent breaking REST, GraphQL, RPC, event, and DB wire contracts via expand-contract versioning, schema diffs, and compatibility gates."
metadata:
  origin: principal-engineering-playbook
---

# API Backward Compatibility & Wire-Contract Gate

Production clients (mobile apps pinned to old versions, third-party webhook consumers, async queue workers, canary instances during rolling deploys) do **not** upgrade atomically with your server. Every contract change must remain backward-compatible across at least **N-1 / N+1 rolling deploys** (and longer for public APIs).

## When to Activate

- Editing REST endpoints, request/response DTOs, status codes, headers, or pagination shapes
- Modifying GraphQL schemas, tRPC routers, gRPC/Protobuf `.proto` files, or webhook/queue event payloads
- Renaming, narrowing, or deleting database columns/tables read by currently running services
- Reviewing PRs that touch `openapi.yaml`, `schema.graphql`, `*.proto`, `routes/`, `controllers/`, or `dto/`

## 1. Breaking vs. Safe Change Matrix

| Change | REST / JSON | GraphQL | gRPC / Protobuf | Async Events / Webhooks | Verdict |
|---|---|---|---|---|---|
| Add optional response field | Safe (ignore-unknown clients) | Safe | Safe (new field number) | Safe | **SAFE** |
| Add optional request field with default | Safe | Safe | Safe | Safe | **SAFE** |
| Add **required** request field | **BREAKING** | **BREAKING** | **BREAKING** | **BREAKING** | **BLOCK** |
| Rename or remove response/request field | **BREAKING** | **BREAKING** | **BREAKING** | **BREAKING** | **BLOCK** |
| Reuse a deleted Protobuf tag number | N/A | N/A | **CORRUPTION** | N/A | **BLOCK (`reserved`)** |
| Change field type (`string` → `int`, scalar → array) | **BREAKING** | **BREAKING** | **BREAKING** | **BREAKING** | **BLOCK** |
| Narrow enum / add new **response** enum value | **BREAKING** for exhaustive clients | **BREAKING** | Caution (`UNSPECIFIED = 0`) | **BREAKING** if unguarded | **REVIEW** |
| Change HTTP status code (`200` → `201`/`204`, `400` → `422`) | **BREAKING** | N/A | N/A | N/A | **BLOCK** |
| Change error code string / error envelope shape | **BREAKING** | **BREAKING** | **BREAKING** | **BREAKING** | **BLOCK** |
| Make previously non-null response field `null` | **BREAKING** | **BREAKING** | Safe (optional) | **BREAKING** | **BLOCK** |
| Change default sort order / pagination cursor format | **BREAKING** | **BREAKING** | **BREAKING** | N/A | **BLOCK** |

## 2. The Expand-Contract Pattern (Zero-Downtime Breaking Evolution)

Never rename or reshape a live field in one PR. Always split across **3+ deploys**:

### Phase 1 — Expand (Dual-Read / Dual-Write)
```typescript
// Accept BOTH old (`full_name`) and new (`display_name`) on write; emit BOTH on read.
const CreateUserSchema = z.object({
  display_name: z.string().min(1).optional(),
  full_name: z.string().min(1).optional(), // deprecated: remove after 2026-09-01
}).refine(d => Boolean(d.display_name || d.full_name), {
  message: "display_name is required",
});

function serializeUser(row: UserRow) {
  return {
    id: row.id,
    display_name: row.displayName,
    full_name: row.displayName, // backward-compat alias during deprecation window
  };
}
```

### Phase 2 — Migrate & Observe
- Emit deprecation signals: RFC 8594 `Deprecation: true`, `Sunset: <HTTP-date>`, and `Link: <docs>; rel="sunset"` headers on REST; `@deprecated(reason: "Use displayName")` on GraphQL; `deprecated = true` on Protobuf.
- Instrument telemetry counters for legacy field reads/writes (`api.deprecated_field.hit{field="full_name",client=...}`).
- Do **not** enter Phase 3 until legacy usage hits `0` (or the announced sunset date passes).

### Phase 3 — Contract (Safe Removal)
- Remove legacy field parsing and serialization.
- For Protobuf, always add `reserved <tag>; reserved "<field_name>";` so no future PR reuses the wire tag.
- For SQL columns, drop column only in a separate migration **after** no running container references it in `SELECT` or `INSERT`.

## 3. Event & Webhook Compatibility Rules

Async queues (SQS, Kafka, BullMQ, RabbitMQ) contain **in-flight messages** produced by the old build while the new consumer deploys (and vice versa during rollback):

1. **Tolerant Reader**: Consumers ignore unknown fields and provide safe defaults for newly added optional fields.
2. **Envelope Versioning**: Include `event_type` + `schema_version` (integer) + `event_id` (UUID for idempotency).
3. **Never Mutate Semantics In-Place**: If `amount` changes from dollars to cents, emit `amount_cents` alongside `amount` or publish `payment.succeeded.v2`.
4. **Dead-Letter Isolation**: Deserialization errors must route to a DLQ with schema version metadata — never poison-pill loop the partition.

## 4. Automated Contract Verification Gates

Run the matching static diff tool against the base branch (`origin/main`) before claiming compatibility:

```bash
# OpenAPI breaking-change check
npx oasdiff breaking base/openapi.yaml head/openapi.yaml

# Protobuf breaking-change check
buf breaking --against '.git#branch=main'

# GraphQL schema breaking-change check
npx @graphql-inspector/cli diff 'git:origin/main:schema.graphql' schema.graphql

# JSON Schema / TypeScript DTO contract tests
npm test -- --grep "contract"
```

## 5. Pre-Merge Contract Review Checklist

- [ ] **Rolling deploy safe**: Old server + new DB, and new server + old client/queue messages both succeed without 5xx or deserialization crashes.
- [ ] **No silent behavioral breaks**: Default page size, sort order, timezone/ISO-8601 format, null vs empty-array semantics, and rate-limit headers preserved.
- [ ] **Contract tests updated**: Consumer-driven or golden snapshot fixtures assert exact wire shape of existing v1 payloads.
- [ ] **Deprecation headers/annotations present** if introducing a replacement field.
- [ ] **Protobuf `reserved` tags** added for any removed field numbers/names.
