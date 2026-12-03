# Vercel + Supabase deployment

BusinessOS now uses PostgreSQL as its production database provider. This deployment target is shared by SaaS and self-hosted mode; it does not change the local SQLite demo.

## Vercel project

- Import `Anakkucing7/businessos` as a new Vercel project named `businessos`.
- Framework: Vite; build command `pnpm build`; output directory `dist`.
- `api/v1/[...path].ts` is a Node Function that delegates to the same API handler used by `pnpm start:api`.
- Set Node.js runtime version 22.x.

## Supabase database

- The Supabase organization must be the separately created **BusinessOS** organization. Do not use the pre-existing `homecare` organization or its project.
- Set Vercel `DATABASE_URL` to the Supabase transaction pooler URL (port 6543), with SSL required and `connection_limit=1` for serverless connections.
- Set `MIGRATION_DATABASE_URL` to the session pooler (port 5432) or direct database connection. Use it for `pnpm db:migrate`, never in browser code.
- Apply `prisma/migrations/20261203030000_postgresql_baseline/migration.sql` once to an empty database using `pnpm db:migrate` and a migration URL. Do not apply the old MySQL files under `docs/legacy-mysql-migrations`.
- Do not set `DATABASE_URL` or `MIGRATION_DATABASE_URL` with a `VITE_` prefix. Do not expose Supabase service role or database credentials to the frontend.

## Verification and current limitations

- `pnpm db:validate`, `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm build` validate code and build output.
- `pnpm test:postgres` requires a separate loopback database named `businessos_test`; it applies migrations and runs database integration tests without resetting the DB.
- The initial migration enables RLS on public tables without anon/authenticated policies because all access is intended through the server API. Server routes still require verified session and tenant membership.
- Production login, organization onboarding, live production dashboard queries, and sales checkout are not implemented. A successful Vercel deployment therefore proves hosting/API foundation only, not a production POS.
