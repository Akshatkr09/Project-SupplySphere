# SupplySphere

SupplySphere is a practical procurement, warehouse, production-planning and quality-management platform for a small manufacturer. It follows the supplied Project 15 brief and keeps integrations intentionally bounded so the core business journeys are demonstrable.

## Core user journeys
1. Procurement creates suppliers and purchase orders.
2. Warehouse records a goods receipt; a single database transaction creates receipt lines and stock-ledger entries. Receipt request keys prevent duplicate posting.
3. Production planning maintains BOMs and work orders, then reserves material only when available stock is sufficient.
4. Production records consumption and finished batches.
5. Quality inspects each batch and holds failed output.
6. Dispatch can be created only for released finished goods.
7. Finance and managers can inspect operational summaries and audit history.

## Roles
- Procurement: suppliers and purchase orders.
- Supplier: supplier-scoped portal view of their own purchase orders.
- Warehouse: receipts and inventory.
- Planner: BOMs, work orders, reservations and MRP.
- Quality: inspections and quality holds.
- Finance: read-only operational and dispatch reporting.
- Admin: all modules and user administration.

Demo accounts (seed data): `admin@supplysphere.demo`, `procurement@supplysphere.demo`, `warehouse@supplysphere.demo`, `planner@supplysphere.demo`, `quality@supplysphere.demo`, `finance@supplysphere.demo`, `supplier@supplysphere.demo` — password for all: `Supply@123`.

## Architecture
- `apps/web`: Next.js App Router + TypeScript + Tailwind-style utility-free CSS dashboard.
- `apps/api`: Express REST API, Prisma ORM, PostgreSQL, JWT access/refresh tokens and role/resource checks.
- `services/planning`: FastAPI/Pydantic MRP calculations and operational analytics.
- PostgreSQL is the system of record. The planning service is stateless and receives validated request payloads from the API. No duplicate business records are stored there.

## Run locally
Prerequisites: Node.js 20+, Python 3.11+, Docker.

1. Copy `.env.example` to `.env` and set `DATABASE_URL` plus JWT secrets.
2. Start infrastructure: `docker compose up -d postgres redis`.
3. Install dependencies: `npm install`.
4. Generate Prisma Client and apply the schema: `npm run db:generate && npm run db:migrate`. The starter uses Prisma schema push; the schema is kept in version control and this can later move to reviewed SQL migrations as the data model stabilizes.
5. Seed demo data: `npm run db:seed`.
6. Start API + web: `npm run dev:api` and `npm run dev:web`.
7. Start planning service: `cd services/planning && python -m venv .venv && pip install -r requirements.txt && uvicorn main:app --reload --port 8000`.

Web: http://localhost:3000 · API: http://localhost:4000 · API docs: http://localhost:4000/docs · Planning: http://localhost:8000/docs

## Environment
See `.env.example`. Never commit real credentials. Set production values in the hosting provider's secret manager.

## Testing and quality
- `npm test`: API/domain tests.
- `npm run lint`: TypeScript checks.
- `cd services/planning && pytest`: planning and analytics tests.
- GitHub Actions runs install, TypeScript checks, Python tests and API tests on pushes and pull requests.

## API documentation
The Express API exposes OpenAPI documentation at `/docs` and the raw specification at `/openapi.json`. An importable Postman collection is in `docs/SupplySphere.postman_collection.json`.

## Deployment
The current hosting layout is:
- **Netlify:** static Next.js export plus the Express API bundled as a serverless function on the same origin. A public Deploy Preview is ready at [SupplySphere preview](https://6b1a9da68bcb682e9537a53b--supply-sphere.netlify.app/).
- **Neon:** dedicated PostgreSQL project supplysphere-db; schema and synthetic demo data have been applied and verified.
- **Cloudflare:** services/planning contains the Python Worker entrypoint and PyWrangler configuration. The FastAPI service still needs a PyWrangler build/deploy run; it is not yet a live endpoint.
- **Render:** the connected Hobby workspace is at its 25-service limit, so no Render service was created.

Before sign-in and database-backed actions work on Netlify, add these as **secret runtime variables** in the Netlify project settings (not public build variables): DATABASE_URL (copy from Neon connection details), JWT_ACCESS_SECRET and JWT_REFRESH_SECRET (two independently generated random secrets). Set WEB_ORIGIN to the public Netlify site origin. Then publish the approved preview to production from the Netlify dashboard. The connected Netlify management permission currently rejects secret-variable writes, so these values were not saved by automation.

For hosted planning/analytics, deploy services/planning using PyWrangler and set PLANNING_SERVICE_URL to its Worker URL. Local FastAPI runs at http://localhost:8000. Never expose the database URL or JWT secrets to the browser or commit them to Git.

## Assessment coverage and boundaries
The implementation maps to all 15 assessment themes: manufacturing UI; REST APIs; relational schema and migrations; RBAC/resource scope and audit; explainable MRP; FastAPI analytics; transactional production workflow; validated CSV import/export and QR-ready item codes; Docker; domain ownership guidance; GitHub Actions; inventory/production regression tests; OpenAPI/Postman; cloud deployment configuration; and incident runbook.

External supplier/shipping systems are sandbox-ready interfaces, not claimed as live third-party integrations. Barcode scanning uses a camera-capable browser input/manual code entry and item-code lookup. Forecasting is a transparent baseline, not an ML forecasting claim. Redis is included for local infrastructure but the core synchronous workflows do not depend on it. Backups, restore drills, DNS and production monitoring must be configured and verified in the hosting account; this repository includes operational instructions but does not claim those activities happened automatically.

## Incident playbook
See [docs/INCIDENT_RUNBOOK.md](docs/INCIDENT_RUNBOOK.md) for stock mismatch, duplicate receipt, failed work order, BOM mismatch, supplier delay and production backlog investigations.
