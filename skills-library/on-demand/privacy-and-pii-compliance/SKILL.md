---
name: privacy-and-pii-compliance
description: "Enforce PII redaction in logs/errors/telemetry, GDPR/CCPA deletion cascades, retention TTLs, data minimization, and immutable audit trails."
metadata:
  origin: principal-engineering-playbook
---

# Data Privacy, PII Redaction & Compliance

Privacy defects are production security incidents: leaking emails, tokens, SSNs, or payment details into structured logs, Sentry breadcrumbs, analytics events, or backups is extremely expensive to remediate after the fact.

## 1. Data Classification & Storage Rules

| Class | Examples | Storage & Logging Rules |
|---|---|---|
| **Restricted / Secret** | Passwords, API keys, JWTs, PAN/CVV, SSN | **NEVER** log, trace, cache in plaintext, or store raw (hash passwords with Argon2id/bcrypt; tokenize cards via Stripe) |
| **Direct PII** | Email, phone, full name, street address, IP | Encrypt at rest & in transit; redact/mask in logs & error reporters; scope access by RBAC + tenant |
| **Pseudonymous / Internal** | `user_id` (UUID), `tenant_id`, feature flags | Safe in structured logs and metrics (never use email as primary key or metric label) |

## 2. Mandatory Log & Telemetry Redaction

Configure central redaction at the logger/SDK boundary (never rely on individual developers remembering):

```typescript
// Pino structured logger redaction example
const logger = pino({
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      '*.password',
      '*.token',
      '*.secret',
      '*.email',
      '*.ssn',
      '*.creditCard',
    ],
    censor: '[REDACTED]',
  },
});
```

- **Sentry / OpenTelemetry**: Set `sendDefaultPii: false`, scrub `Authorization`/`Cookie` headers and query-string tokens in `beforeSend`, and disable session replay input capture on auth/payment fields.
- **URLs**: Never place emails, reset tokens, or API keys in URL query parameters (they leak into proxy/CDN/browser access logs).

## 3. GDPR / CCPA Right-to-Erasure & Retention Cascades

1. **Deletion Pipeline**: Maintain a single `deleteUserData(userId)` orchestrator covering primary DB rows, object storage (`S3`/`R2` uploads), search indexes, Redis caches, and third-party webhooks/processors.
2. **Audit vs Erasure Conflict**: Preserve financial/legal invoices and security audit logs by **anonymizing** PII columns (`email = 'deleted-' || id || '@redacted.invalid'`, nulling name/IP) while keeping referential integrity and immutable audit IDs.
3. **Retention TTLs**: Enforce explicit automated TTLs on sessions, verification tokens, soft-deleted records (`30d`), and raw access logs (`30–90d`).

## 4. Verification Checklist

- [ ] Grep logger/telemetry calls (`logger.`, `console.`, `captureException`) for raw `req.body`, `req.headers`, `user.email`, or `token`.
- [ ] Verify error responses sent to clients never leak stack traces, SQL queries, or internal PII.
- [ ] Verify automated test covers user deletion cascade and confirms redacted/deleted fields cannot be queried back.
