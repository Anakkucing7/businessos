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

This local demo is for end-to-end evaluation. It is not production-ready multi-tenant infrastructure: identity/authentication, tenant authorization, production database wiring for sales/inventory, purchasing, HPP, and double-entry accounting are still future implementation work. Prisma is prepared for MySQL/MariaDB; configure `DATABASE_URL` for those workflows. Do not treat local simulated business records as live business data.

## Module boundaries

- `src/modules/identity`: principal and organization scope contracts.
- `src/modules/dashboard`: dashboard API contract and Corbel adapter.
- `src/modules/pos`: cashier contracts, client API, and POS page.
- `src/server`: Prisma client configured for the MySQL/MariaDB adapter.
- `prisma`: identity, template/module registry, and dashboard-layout schema.
- `dev`: development-only SQLite API and visibly labeled fixture data.
