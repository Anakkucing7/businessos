# BusinessOS

BusinessOS is a modular, multi-tenant POS and business operations platform for SaaS and self-hosted deployments.

## Local development

Requirements: Node.js 22.13+ and pnpm 10+.

```powershell
pnpm install
pnpm db:generate
pnpm db:validate
pnpm dev -- --host 127.0.0.1
```

Open the URL printed by Vite (normally `http://127.0.0.1:5173`). For local browser coverage, install Chrome and run `pnpm test:e2e`. The E2E config starts an isolated Vite server and uses a temporary SQLite database. Unit/integration tests run with `pnpm test`; static checks use `pnpm typecheck`, `pnpm lint`, and `pnpm build`.

## Current local demo

The original Corbel Sales Dashboard source from [21st.dev](https://21st.dev/@codeandchill/components/corbel-sales-dashboard) is integrated in `src/components/ui/corbel-sales-dashboard.tsx`, preserving its dashboard structure and theme behavior. The shell includes a usable cashier flow: product search, cart quantity changes, cash/QRIS/transfer selection, change calculation, receipt, and stock updates. A development-only Vite API serves the dashboard and cashier from a local SQLite database. Demo data is visibly labeled and never registered in a production build.

The demo API validates requests, stores integer IDR amounts, applies checkout and stock reduction in one SQLite transaction, rejects insufficient cash, and makes request retries idempotent. The default development data path is `prisma/dev-demo.sqlite` (git-ignored); set `BUSINESSOS_DEMO_DATABASE_PATH` to use another file. Stop the dev server before deleting that file to reseed it.

## Independent production API foundation

The API is a separate Node process and does not run through Vite middleware. Configure the server-side `.env` from `.env.example`, then:

```powershell
pnpm db:generate
pnpm db:validate
pnpm db:migrate
pnpm build:api
pnpm start:api
```

`pnpm build` also builds the API. The API defaults to `127.0.0.1:4000`; set `API_HOST`/`API_PORT` for the deployment. `GET /api/v1/health` is process liveness, `GET /api/v1/ready` checks the configured MySQL/MariaDB connection, and `GET /api/v1/context` returns a principal only for a valid server-side session and organization membership. Set `BUSINESSOS_API_TARGET=http://127.0.0.1:4000` before `pnpm dev` to proxy Vite requests to the independent API; this disables the SQLite demo middleware. Without that setting, the existing labeled demo remains active.

There is deliberately no login/session-creation endpoint yet. No OIDC provider or trusted authentication adapter has been selected, so the API fails closed rather than pretending a browser identity is authenticated. `identity_sessions` stores only token hashes for the future provider integration; obtain a production session exclusively from a verified external identity flow. Cookie-backed mutation routes will also need CSRF/origin checks.

This local demo and production API foundation are not a production-ready business platform. Tenant-aware session validation, membership resolution, RBAC, Prisma/MySQL readiness, and schema migrations are established, but production sales, inventory, purchasing, HPP, accounting, audit event writes, user provisioning, and login are still unfinished. Do not treat simulated dashboard or cashier records as live business data.

## MySQL development and integration testing

The supported provider is Prisma's MySQL connector with InnoDB, foreign keys, utf8mb4, JSON, and transactions. Prisma 7 documents support for MySQL 5.6+ and MariaDB 10.0+; BusinessOS CI verifies MySQL 8.4 and MariaDB 11.4.14. TiDB has not been verified and is not supported by this project yet. See [Prisma's MySQL connector support](https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/mysql) and [Prisma's supported database matrix](https://www.prisma.io/docs/orm/reference/supported-databases).

```powershell
Copy-Item .env.example .env
Copy-Item .env.mysql.example .env.mysql
pnpm db:dev:up
pnpm db:generate
pnpm db:validate
pnpm db:migrate
pnpm test:mysql
```

The Compose stack uses MariaDB 11.4.14 with a persistent volume and creates separate `businessos_dev` and `businessos_test` databases. `.env.mysql` contains local credentials and is git-ignored. The MySQL suite only accepts loopback `businessos_test`, applies pending migrations with `migrate deploy`, and never resets or drops the schema. Stop the server with `pnpm db:dev:stop`; data remains in its volume. Do not point the integration runner at a production or shared database.

`pnpm test` excludes the MySQL suite so normal unit tests run without a database. The required integration suite is `pnpm test:mysql`; it exits safely with a clear message when its dedicated database URL is missing.

See [`docs/production-foundation.md`](docs/production-foundation.md) for the repository audit, tenant isolation rules, audit strategy, migration plan, and remaining production requirements.

## Module boundaries

- `src/modules/identity`: principal and organization scope contracts.
- `src/modules/identity/auth.ts`: session hash resolution, tenant membership binding, and role authorization.
- `src/modules/dashboard`: dashboard API contract and Corbel adapter.
- `src/modules/pos`: cashier contracts, client API, and POS page.
- `src/server`: independent Node HTTP API and Prisma client configured for the MySQL/MariaDB adapter.
- `prisma`: identity, template/module registry, and dashboard-layout schema.
- `dev`: development-only SQLite API and visibly labeled fixture data.
