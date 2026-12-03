# BusinessOS architecture audit and production foundation

**Status:** foundation only; not a production-ready business platform.

## Repository audit

### Current entry points

| Area | Entry point | Current role |
| --- | --- | --- |
| Browser application | `src/main.tsx` → `src/app/BusinessOSApp.tsx` | React application mounted by Vite; Corbel dashboard and local cashier UI. |
| Frontend development server | `vite.config.ts` | Serves the browser application. By default it installs `dev/demo-api.ts` as a development middleware. |
| Local demo API | `dev/demo-api.ts` | Node SQLite API, only installed by the Vite dev server. The demo fixture is explicitly labeled. It is not imported by the production API entry point. |
| Production API | `src/server/main.ts` → `src/server/http.ts` | Independent Node HTTP process, built to `dist-api/main.js`; no Vite middleware dependency. |
| Database client | `src/server/prisma.ts` | Prisma 7 client factory using the MariaDB driver adapter and `DATABASE_URL`. |
| Schema and migrations | `prisma/schema.prisma`, `prisma/migrations/` | MySQL-compatible schema. This task creates a baseline migration for identity sessions and audit events along with the existing identity/template tables. |

### Dependency and risk findings

- React 19, Vite 8, TypeScript 5.9, Prisma 7, Tailwind CSS 4, Zod 4, Vitest, and Playwright are present. No production HTTP framework or authentication provider was previously installed.
- Before this task, the only runnable API was registered inside Vite development middleware. `pnpm build` emitted a static frontend; it did not create a production API process.
- The local SQLite fixtures contain example financial figures and products. They remain restricted to development and must never be used as production records.
- `src/modules/identity/session.ts` was a principal/scope contract only. It did not prove that a user was authenticated or a member of the requested organization.
- The Prisma schema previously held organization, user, membership, business profile, modules, and dashboard layouts only. It had no persisted sessions, migration history, business ledgers, or audit log.
- There is no database instance configured by this repository. Schema/migration generation and API health can be verified locally, but MySQL transaction behavior and production login cannot be certified here.
- The Corbel component remains the original 21st.dev source integrated at `src/components/ui/corbel-sales-dashboard.tsx`. This task does not alter its design or connect demo figures to production data.

## Runtime and deployment shape

The app remains a TypeScript modular monolith with two deployable processes:

1. A static React/Vite frontend.
2. A Node HTTP API built from the same repository and business logic.

SaaS and self-hosted installations use the same API binary and MySQL/MariaDB schema. Deployment configuration supplies database credentials, host/port, identity-provider settings, and a same-origin reverse proxy or explicit frontend API target. Database secrets stay in server environment variables; the frontend receives only JSON responses.

Run the production API locally after setting `DATABASE_URL`:

```powershell
pnpm db:generate
pnpm db:validate
pnpm db:migrate
pnpm build:api
pnpm start:api
```

The API listens on `127.0.0.1:4000` by default (`API_HOST` and `API_PORT` configure it). `GET /api/v1/health` is process liveness and does not touch the database. `GET /api/v1/ready` executes a database query and reports readiness. `GET /api/v1/context` returns the authenticated user and organization membership; it requires a valid session cookie and `X-BusinessOS-Organization-Id`.

To run the existing Vite frontend against the separate API, set `BUSINESSOS_API_TARGET=http://127.0.0.1:4000` before starting Vite. This disables its local demo middleware and proxies `/api/v1` to the API. With no target configured, the existing visibly labeled SQLite demo remains the default local development workflow.

The API intentionally has no login route. A future OIDC or other trusted identity-provider integration must validate issuer, audience, signature, expiry, nonce/state, and account provisioning before it creates a random opaque session token. Store only its SHA-256 hash in `identity_sessions`; issue the token with `HttpOnly`, `Secure`, `SameSite=Lax`, and `Path=/` cookie attributes. Revoke sessions server-side on logout and expire them on a short, configurable lifetime. Unsafe cookie-authenticated routes must also enforce CSRF/origin checks. Do not create sessions from a browser supplied user ID, email, role, or tenant ID.

## Tenant isolation and authorization

- The browser may request an organization ID, but that value is only a selector. `resolveRequestPrincipal` first resolves an unexpired, unrevoked session by token hash and then performs a fresh `(userId, organizationId)` membership lookup. A missing membership is forbidden. The role is read from the database and never accepted from a request.
- All future organization repositories must accept a server-created principal/context and include its `organizationId` in every read, update, delete, unique key, and transaction. Do not accept a standalone tenant ID as authority.
- Tenant-owned tables should use composite unique keys such as `(organizationId, id)` and composite foreign keys to stop cross-tenant references at the database boundary. Where Prisma relation support makes a composite constraint awkward, use explicit repository checks and migration SQL constraints.
- Authorization is deny-by-default. `hasPermission` is the initial role map; module handlers must check a named permission server-side before database access or mutation. Dashboard customization must use the same checks.
- A service route must not rely on obscurity, a client-side role, or UI visibility. Liveness is public; database readiness reveals only a generic result; context requires a verified membership.

## Session and audit schema

`identity_sessions` stores a user ID, unique token hash, created/expiry/last-seen timestamps, and revocation timestamp. It is not a password or identity-provider replacement. Session creation and OIDC linkage are intentionally not exposed until a trusted provider is selected.

`audit_events` is append-oriented and carries optional organization/actor references, request ID, action, resource type/id, JSON metadata, and timestamp. Application code should expose a single insert operation and never update/delete events. Production DB roles should receive `INSERT`/`SELECT` but no `UPDATE`/`DELETE` for this table; migration/retention credentials should be separate and auditable. Audit writes for sales, inventory, membership, and accounting do not exist yet and must be committed in the same business transaction as their mutation.

## Database model and migration plan

The current schema uses `String @db.Char(36)` UUIDs and tenant-keyed relations. New sessions and audit events are added in this task. There are no production products, balances, sale, purchase, or journal records yet. Do not seed financial records in production.

| Phase | Tables / records | Integrity design |
| --- | --- | --- |
| Foundation (this task) | organizations, users, organization_memberships, business_profiles, organization_modules, dashboard_layouts, identity_sessions, audit_events | Unique membership key; hash-only opaque session token; append-only audit policy. |
| Catalog | products, product_variants, units, tax rules | Unique `(organizationId, sku)` and tenant-composite references; money `DECIMAL(19,4)`. |
| Warehouse | warehouses, inventory_balances projection, stock_movements ledger | Quantity `DECIMAL(19,4)`; immutable signed movement rows; conditional balance updates/versioning within a DB transaction; reconciliation from ledger. |
| Purchasing and costing | suppliers, purchase_orders/items, goods_receipts/items, cost_layers, recipes, recipe_components | Snapshot received quantities and unit costs; preserve source-document references; approved/posted records reversed instead of edited. |
| Sales | sales, sale_items, payments, idempotency_keys | Unique `(organizationId, idempotencyKey)`; historical product name, quantity, unit price, discount/tax, and cost snapshot on each item. |
| Accounting | chart_of_accounts, journal_entries, journal_lines, fiscal_periods | Posted journals immutable; reversals append new entries; every entry must balance debit and credit, enforced in transaction and migration/database constraints where available. |

All currency amounts and unit costs use MySQL `DECIMAL(19,4)` (and Prisma `Decimal`), never JavaScript floating-point math. Convert API inputs from validated decimal strings to Prisma Decimal on the server. Quantity/weight precision is explicit and separate. For each sale, one transaction should reserve/check tenant-scoped stock, write sale/payment/stock movement/cost snapshot, post balanced journal lines when accounting is enabled, store the idempotent response, and append the audit event. On any failure, all writes roll back. Concurrency must be handled with row locking or conditional versioned updates and tested against the selected MySQL/MariaDB version.

The initial migration is a baseline for the current identity/template/dashboard tables plus sessions and audit events. Subsequent business tables should arrive as small reviewed migrations with backfill/locking strategy, indexes, rollback notes, and tenant-composite constraints. Do not generate or deploy product, sale, inventory, purchasing, or accounting migrations before their domain contracts and transaction tests are implemented.

## Error handling, observability, and network boundary

The API emits a stable JSON error envelope with a request ID, maps expected identity and validation failures to 4xx, hides internal/DB detail behind generic 5xx messages, and logs only request ID plus error class. Credentials, cookies, SQL, and raw exception messages must never be returned to a browser or written to routine logs. The current API deliberately does not enable cross-origin access; put frontend and API behind a same-origin reverse proxy unless a later, explicit CORS policy is reviewed.

## Test coverage and limits

- Identity tests cover opaque token hashing, expiration/revocation, missing sessions, malformed organizations, cross-tenant membership denial, and role permissions.
- HTTP tests exercise the independent Node server, liveness/readiness, request validation, auth/tenant denial, error sanitization, method handling, and safe headers without Vite.
- Existing local SQLite integration tests cover checkout totals, cash change, atomic stock/dashboard persistence, idempotent replay, conflicting replay rejection, insufficient tender, and forced database failure rollback. This validates the explicitly local demo transaction, not Prisma/MySQL isolation semantics.
- A live MySQL/MariaDB integration test, real OIDC/browser login, CSRF tests for mutating production routes, migration execution against a supported database version, audit DB grants, and load/security testing remain required before production use.
