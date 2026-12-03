# BusinessOS — Codex Development Instructions

## Project Identity
BusinessOS is a modular, multi-tenant Point of Sale and Business Management platform supporting multiple business types.

Product modes:
- SaaS
- Self-hosted

Both modes must use the same codebase and business logic.

## Mandatory UI Rules

1. Use the original 21st.dev components whenever a component reference is provided.
2. The primary dashboard reference is:
   https://21st.dev/@codeandchill/components/corbel-sales-dashboard
3. Obtain the original component source through 21st.dev. Do not recreate the Corbel dashboard from screenshots.
4. Preserve its original visual identity, layout, interactions, typography, spacing, palette behavior, and theme behavior unless an adaptation is explicitly required.
5. Integrate the component into the existing application architecture rather than replacing the entire application with a demo.
6. Adapt its data source to real BusinessOS data.
7. Do not leave demo or placeholder business figures in production screens.
8. Additional UI components should preferably come from 21st.dev, shadcn/ui, or the project's existing component library.
9. Do not introduce arbitrary gradients, glassmorphism, excessive cards, or unrelated visual styles.
10. Maintain responsive desktop, tablet, and mobile layouts.

## Development Rules

- Inspect the existing repository before making changes.
- Never overwrite existing working features without understanding their dependencies.
- Use TypeScript.
- Keep business modules isolated and reusable.
- Validate all inputs on the server.
- Enforce organization-level data isolation.
- Use Decimal-safe calculations for money.
- Use transactional operations for financial and inventory mutations.
- Add tests for critical business logic.
- Run typecheck, lint, and build after meaningful changes.
- Never claim a test passed unless it was actually executed.

## Product Architecture

Build a modular monolith with:
- Identity and authentication
- Multi-tenancy
- Business templates
- Module registry and dependencies
- POS and sales
- Product catalog
- Inventory and warehouse
- Purchasing
- HPP and costing
- Double-entry accounting
- Employees and permissions
- Customer management
- Reporting and analytics
- Dashboard visual builder
- Audit logs

## Template Engine

Templates are configurations, not separate applications.

Initial templates:
- Cafe and Restaurant
- Retail and Grocery
- Barbershop and Salon
- Fashion and Clothing
- Workshop and Repair
- Distributor and Warehouse
- Custom Business

Users must be able to enable optional modules while respecting module dependencies.

## Dashboard Customization

Users can:
- Drag and drop widgets
- Resize widgets
- Add and remove widgets
- Change widget configurations
- Save multiple dashboard layouts
- Customize themes
- Configure role-based dashboards

Never allow dashboard customization to bypass backend permissions.

## Development Approach

Work incrementally:
1. Inspect and plan.
2. Implement one coherent feature.
3. Test it.
4. Review the implementation.
5. Document architectural decisions.
6. Report modified files, test results, and remaining issues.

Do not attempt to implement the entire platform in one massive code generation step.

## Important

BusinessOS must be a real operational platform, not a static dashboard prototype. Financial accuracy, inventory consistency, tenant isolation, and maintainability take priority over superficial visual completeness.