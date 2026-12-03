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

`pnpm build` also builds the standalone API. The API defaults to `127.0.0.1:4000`; set `API_HOST`/`API_PORT` for deployment. `GET /api/v1/health` is process liveness, `GET /api/v1/ready` checks PostgreSQL, and `GET /api/v1/context` requires a valid server-side session and organization membership. `api/v1/[...path].ts` exposes that same API handler as a Vercel Node Function. Set `BUSINESSOS_API_TARGET=http://127.0.0.1:4000` before `pnpm dev` to proxy Vite requests to the standalone API; without it, the labeled SQLite demo remains active.

There is deliberately no login/session-creation endpoint yet. No OIDC provider or trusted authentication adapter has been selected, so the API fails closed rather than pretending a browser identity is authenticated. `identity_sessions` stores only token hashes for the future provider integration; obtain a production session exclusively from a verified external identity flow. Cookie-backed mutation routes will also need CSRF/origin checks.

This local demo and production API foundation are not a production-ready business platform. Tenant-aware session validation, membership resolution, RBAC, Prisma/PostgreSQL readiness, and schema migrations are established, but production sales, purchasing, HPP, accounting, user provisioning, and login are still unfinished. Do not treat simulated dashboard or cashier records as live business data.

## PostgreSQL development and integration testing

The production schema targets PostgreSQL 17 and is prepared for the BusinessOS Supabase project. Financial and quantity data use PostgreSQL `DECIMAL(19,4)`, ledger source rows are immutable, and RLS is enabled without browser-access policies. The backend accesses the database using server-side credentials only.

```powershell
Copy-Item .env.postgres.example .env.postgres
pnpm db:dev:up
pnpm db:generate
pnpm db:validate
pnpm db:migrate
pnpm test:postgres
```

Compose uses PostgreSQL 17 and initializes separate `businessos_dev` and `businessos_test` databases. `.env.postgres` is git-ignored. The integration runner accepts only the loopback `businessos_test` database, applies migrations without resetting or dropping the schema, and uses the real Prisma adapter. Stop the service with `pnpm db:dev:stop`; its volume is preserved.

`pnpm test` excludes the PostgreSQL integration suite so unit tests do not require a database. Run the integration suite with `pnpm test:postgres`.

## Vercel and Supabase

`vercel.json` builds the Vite frontend and serves `/api/v1/*` through the same production handler. Configure `DATABASE_URL` in Vercel with the Supabase transaction pooler (port 6543, database `postgres`, TLS enabled, `connection_limit=1`). Configure `MIGRATION_DATABASE_URL` with a direct or session-pooler connection for schema deployment. Both values are server-only and must never use the `VITE_` prefix. Apply the baseline migration once using the migration URL before exposing production data.

The deployed shell still requires a production login and organization onboarding flow. Until those exist, it cannot act as a live cashier and must not use the local demo data as production records.

See [`docs/vercel-supabase-deployment.md`](docs/vercel-supabase-deployment.md) for the environment and deployment setup.

See [`docs/production-foundation.md`](docs/production-foundation.md) for the repository audit, tenant isolation rules, audit strategy, migration plan, and remaining production requirements.

## Module boundaries

- `src/modules/identity`: principal and organization scope contracts.
- `src/modules/identity/auth.ts`: session hash resolution, tenant membership binding, and role authorization.
- `src/modules/dashboard`: dashboard API contract and Corbel adapter.
- `src/modules/pos`: cashier contracts, client API, and POS page.
- `src/server`: independent Node HTTP API and Prisma client configured for PostgreSQL.
- `prisma`: identity, template/module registry, and dashboard-layout schema.
- `dev`: development-only SQLite API and visibly labeled fixture data.
