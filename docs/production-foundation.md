# BusinessOS architecture audit and production foundation

> Historical audit: this document was written when the production database provider was MySQL/MariaDB. The current deployment target is PostgreSQL/Supabase; see [`vercel-supabase-deployment.md`](vercel-supabase-deployment.md). The previous MySQL migrations are preserved under `legacy-mysql-migrations/` and must not be applied to Supabase.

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

`audit_events` is append-oriented and carries optional organization/actor references, request ID, action, resource type/id, JSON metadata, and timestamp. Application code should expose a single insert operation and never update/delete events. Production DB roles should receive `INSERT`/`SELECT` but no `UPDATE`/`DELETE` for this table; migration/retention credentials should be separate and auditable. Product, variant, category, unit, warehouse, inventory policy, and stock movement writes now append audit rows in the same transaction. Membership, sales, and accounting audit workflows remain future work.

## Database model and migration plan

The current schema uses `String @db.Char(36)` UUIDs and tenant-keyed relations. Sessions, audit events, idempotency records, catalog, warehouses, and stock ledger are now present. No production catalog, stock, sale, purchase, or journal rows are seeded. Do not seed financial records in production.

| Phase | Tables / records | Integrity design |
| --- | --- | --- |
| Foundation (task 02) | organizations, users, organization_memberships, business_profiles, organization_modules, dashboard_layouts, identity_sessions, audit_events | Unique membership key; hash-only opaque session token; append-only audit policy. |
| Request integrity (task 03) | idempotency_records | Unique `(organizationId, operation, key)`; payload hash mismatch must conflict; response snapshot expiry/retention must be enforced by the calling service. |
| Catalog (task 04) | product_categories, units_of_measure, products, product_variants | Unique `(organizationId, sku/barcode/code/name)`; tenant-composite category/unit/product references; selling price and cost are `DECIMAL(19,4)`. |
| Warehouse and inventory (task 04) | warehouses, inventory_documents/lines, inventory_balances projection, stock_movements ledger | Quantity and unit cost are `DECIMAL(19,4)`; tenant-composite references; signed movement rows protected against SQL UPDATE/DELETE by database triggers; conditional balance writes in a serializable transaction; scoped reconciliation from ledger. |
| Purchasing and costing | suppliers, purchase_orders/items, goods_receipts/items, cost_layers, recipes, recipe_components | Snapshot received quantities and unit costs; preserve source-document references; approved/posted records reversed instead of edited. |
| Sales | sales, sale_items, payments, idempotency_keys | Unique `(organizationId, idempotencyKey)`; historical product name, quantity, unit price, discount/tax, and cost snapshot on each item. |
| Accounting | chart_of_accounts, journal_entries, journal_lines, fiscal_periods | Posted journals immutable; reversals append new entries; every entry must balance debit and credit, enforced in transaction and migration/database constraints where available. |

All currency amounts and unit costs use MySQL `DECIMAL(19,4)` (and Prisma `Decimal`), never JavaScript floating-point math. Convert API inputs from validated decimal strings to Prisma Decimal on the server. Quantity/weight precision is explicit and separate. For each sale, one transaction should reserve/check tenant-scoped stock, write sale/payment/stock movement/cost snapshot, post balanced journal lines when accounting is enabled, store the idempotent response, and append the audit event. On any failure, all writes roll back. Concurrency must be handled with row locking or conditional versioned updates and tested against the selected MySQL/MariaDB version.

The initial migration is a baseline for identity/template/dashboard tables plus sessions and audit events. The next migration adds the tenant-scoped idempotency constraint store. Migration `20261203020000_product_inventory` adds the catalog, units, warehouses, source documents/lines, stock balance projection, stock movement ledger, negative-stock organization policy, tenant composite foreign keys, and append-only ledger triggers. Do not edit a migration after it is applied. DDL/trigger installation is forward-only; restoring a backup is the rollback strategy for a bad production migration. Future purchasing and accounting work should continue as reviewed migrations with backfill/locking strategy, rollback notes, indexes, and tenant-composite constraints.

## Product catalog and inventory domain (task 04)

`products` is a tenant-scoped catalog record. A product points to an optional same-organization category and a required same-organization base unit. SKU/barcode and prices belong to `product_variants`, which supports tenant-unique SKU and nullable tenant-unique barcode. `sellingPrice` and nullable manually recorded `unitCost` are Prisma Decimal / MySQL `DECIMAL(19,4)` values. API inputs must be decimal strings; future checkout must read price and cost from the stored variant instead of trusting the browser.

`warehouses` are organization-scoped and can be active or inactive. `inventory_balances` is a current-quantity projection keyed by `(organizationId, warehouseId, variantId)`. Stock source documents have a header and lines. Each immutable `stock_movements` row references its organization, source document and line, variant, warehouse, and current organization membership for its actor. Composite foreign keys prevent a product, unit, category, warehouse, or source document from crossing tenant boundaries. SQL triggers reject UPDATE and DELETE on posted source documents, lines, and ledger rows; corrections use a new reversal/adjustment document.

Production endpoints cover category/unit listing and creation; product listing/detail/create/update; variant create/update; warehouse list/create/update; balance lookup; movement history and posting; owner/admin negative-stock policy read/update; and filtered balance-to-ledger reconciliation. All domain routes require verified session, organization membership, role permission, server-side Zod validation, and stable JSON errors. Mutations require JSON and decimal-string money/quantities with up to four fractional digits.

Stock posting is restricted to opening balance, stock adjustment, return, and warehouse transfer. The schema reserves `SALE` and `PURCHASE_RECEIPT`, but the public endpoint rejects them until sales/purchasing services own those documents. Posting writes an idempotency record, document/line, balance projection, signed movement(s), and audit event in a Prisma interactive `SERIALIZABLE` transaction. Negative movements use conditional balance updates unless the organization owner/admin explicitly enables `allowNegativeStock`; transfer writes both sides atomically. Prisma P2034 conflicts are retried up to three times. Reconciliation compares bounded results of at most 500 balances / 5,000 movements; large history requires a background maintenance job.

The catalog UI is entered from Corbel's Products navigation and uses the existing Corbel CSS variables, theme/palette container, and responsive patterns. In labeled SQLite demo mode it is read-only and reads the existing local demo product API. It does not send demo records to Prisma or create fictional production stock/warehouse rows.

### Inventory limitations and operational controls

- `unitCost` is manually recorded, not an average-cost/FIFO costing engine. Recipes/BOM, purchasing, supplier receipts, sales posting, return approval, accounting journals, tax, discounts, and unit conversion are not implemented.
- Existing cashier behavior remains the independent local SQLite demo, not a production checkout path. No sale or purchase movement can be created via the manual inventory endpoint.
- Product creation starts with one variant; further variants can be added through the API. Product/variant/warehouse removal is soft deactivation only.
- The migration principal needs MySQL/MariaDB `TRIGGER` privilege to install immutability triggers. When binary logging is enabled, it also needs elevated trigger-creator capability (MySQL `log_bin_trust_function_creators=1` configured by the DBA/managed-service parameter group, or an administrator account allowed to create triggers). CI uses the root account only for its disposable service database. Runtime DB credentials should not receive UPDATE/DELETE for `stock_movements`. The repository currently uses one `DATABASE_URL`; migration/runtime credential separation and a least-privilege deploy role remain production requirements.
- Tenant erasure/retention needs a reviewed process; do not hard-delete an organization with posted inventory history.

## Error handling, observability, and network boundary

The API emits a stable JSON error envelope with a request ID, maps expected identity and validation failures to 4xx, hides internal/DB detail behind generic 5xx messages, and logs only request ID plus error class. Credentials, cookies, SQL, and raw exception messages must never be returned to a browser or written to routine logs. The current API deliberately does not enable cross-origin access; put frontend and API behind a same-origin reverse proxy unless a later, explicit CORS policy is reviewed.

## Test coverage and limits

- Identity tests cover opaque token hashing, expiration/revocation, missing sessions, malformed organizations, cross-tenant membership denial, and role permissions.
- HTTP tests exercise the independent Node server, liveness/readiness, request validation, auth/tenant denial, error sanitization, method handling, and safe headers without Vite.
- Existing local SQLite integration tests cover checkout totals, cash change, atomic stock/dashboard persistence, idempotent replay, conflicting replay rejection, insufficient tender, and forced database failure rollback. This validates the explicitly local demo transaction, not Prisma/MySQL isolation semantics.
- The MySQL/MariaDB suite must pass against every database version selected for deployment; this host has not run it yet. Same-origin checks are present for cookie-authenticated mutations; full OIDC/browser login, proxy-origin verification, production audit DB grants, and load/security testing remain required before production use.

## MySQL-compatible database support

The repository pins Prisma ORM/CLI and `@prisma/adapter-mariadb` to the Prisma 7 line. Prisma's v7 MySQL connector documents MySQL 5.6+ and MariaDB 10.0+; its supported-databases matrix also lists MySQL 8.0/8.4 and MariaDB 11.0+. The local Compose target is pinned to MariaDB 11.4.14 LTS. CI runs the same integration suite on MySQL 8.4 and MariaDB 11.4.14. TiDB is not in the Prisma supported-database matrix used here and has not been tested; treat it as unsupported by BusinessOS until a separate compatibility suite passes.

Required features/configuration for this schema: InnoDB, transactions, foreign keys, utf8mb4, JSON, native indexes, and MySQL-compatible `DATETIME(3)` / `CHAR(36)` / `VARCHAR` behavior. Migration deployment must have `CREATE`, `ALTER`, `INDEX`, `REFERENCES`, and `TRIGGER` privileges plus the server's binlog trigger-creator setting described above. Configure TLS for remote services. Do not copy local Compose credentials into a hosted environment.

Run the local database by copying `.env.mysql.example` to `.env.mysql` and `.env.example` to `.env`, then run `pnpm db:dev:up`, `pnpm db:migrate`, and `pnpm test:mysql`. The Compose file persists data in a named volume. `pnpm db:dev:stop` only stops the service and preserves the volume; there is intentionally no destructive reset command. The MySQL test runner requires a loopback URL whose database name is exactly `businessos_test`, rejects the configured application URL if it points at that same database, runs `prisma migrate deploy` (never reset), then runs the real Prisma integration suite. Integration rows use unique IDs and are left in the dedicated test database so append-only source/ledger triggers remain in force; CI uses a disposable service database. Replace a local test DB only after independently confirming its database name and that it contains no needed data.

Migration deployment is forward-only in this repository. MySQL/MariaDB DDL can commit implicitly, so a failed deployment is not guaranteed to roll back as one transaction. Back up before production migration, inspect `_prisma_migrations` and the actual schema after failures, then repair with an explicit Prisma migration resolution or a reviewed forward migration. Do not edit a baseline migration after it has been applied to any persistent database.

The current execution host has no Docker executable, MySQL/MariaDB server/service, or database connection variables. Compose and the real integration suite are prepared, but migrations and real-database tests cannot be truthfully reported as run from this host. GitHub Actions has a MySQL/MariaDB service matrix so a pushed revision can run those tests on an isolated clean server.

## Frontend bundle

The Corbel dashboard and cashier pages are loaded with React lazy imports. Their source and rendered interactions are unchanged; this lets Vite emit separate dashboard and cashier chunks instead of placing both in the initial application bundle. The build report records the measured initial and lazy chunk sizes. Keep checking these sizes after adding modules and split heavier views behind user navigation where appropriate.
