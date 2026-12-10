# SupplySphere

SupplySphere is a practical procurement, warehouse, production-planning and quality-management platform for a small manufacturer. It is designed around the supplied Project 15 assessment brief, with the core business workflows kept straightforward and demonstrable.

## Live deployment

- **Public Netlify Deploy Preview:** https://6b1a9da68bcb682e9537a53b--supply-sphere.netlify.app/
- **Netlify project dashboard:** https://app.netlify.com/projects/supply-sphere
- **GitHub repository:** https://github.com/Akshatkr09/Project-SupplySphere

The Netlify preview is marked **Ready** and includes the static frontend and an Express API serverless function. This is a deploy-preview URL, not a confirmed production release on the primary `supply-sphere.netlify.app` domain.

### Production configuration still required

The Netlify account currently rejects environment-variable writes through the connected management integration (HTTP 403). As a result, the following values have **not** been configured on the hosted site, and hosted sign-in/database-backed operations have not yet been verified:

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Neon PostgreSQL connection string; store as a secret |
| `JWT_ACCESS_SECRET` | Random JWT access-token signing secret; store as a secret |
| `JWT_REFRESH_SECRET` | A separate random JWT refresh-token signing secret; store as a secret |
| `WEB_ORIGIN` | Public Netlify site origin, used for origin/CORS configuration |

Add these in the [Netlify environment-variable settings](https://app.netlify.com/sites/supply-sphere/configuration/env). Keep database credentials and JWT secrets private and scoped to Functions/Runtime. After saving them, trigger a new deployment, verify login and database-backed workflows, and then publish the verified build to production.

The Neon database project has been provisioned, its schema applied, and synthetic demonstration records seeded and checked. Do not put its connection string or any signing secrets in this repository, README, browser bundle, or public issue.

### Hosting status

| Component | Provider | Status |
| --- | --- | --- |
| Web frontend | Netlify | Public Deploy Preview ready |
| Express API | Netlify Functions | Function included in preview; hosted auth/database flows await environment configuration and verification |
| PostgreSQL | Neon | Project, schema and demo data provisioned |
| Planning / analytics | Cloudflare Workers | Worker entrypoint and PyWrangler configuration are in the repository; service is not yet deployed |
| Alternative API hosting | Render | No service created; connected Hobby workspace had reached its 25-service limit |

## Core user journeys

1. Procurement creates suppliers and purchase orders.
2. Warehouse records a goods receipt; a single database transaction creates receipt lines and stock-ledger entries. Receipt request keys prevent duplicate posting.
3. Production planning maintains bills of materials (BOMs) and work orders, then reserves material only when available stock is sufficient.
4. Production records material consumption and finished batches.
5. Quality inspects each batch and holds failed output.
6. Dispatch can be created only for released finished goods.
7. Finance and managers can inspect operational summaries and audit history.

## Roles

- **Procurement:** suppliers and purchase orders.
- **Supplier:** supplier-scoped view of their own purchase orders.
- **Warehouse:** receipts and inventory.
- **Planner:** BOMs, work orders, reservations and material planning.
- **Quality:** inspections and quality holds.
- **Finance:** read-only operational and dispatch reporting.
- **Admin:** all modules and user administration.

## Demo accounts

The seeded demo users are:

| Role | Email |
| --- | --- |
| Admin | `admin@supplysphere.demo` |
| Procurement | `procurement@supplysphere.demo` |
| Warehouse | `warehouse@supplysphere.demo` |
| Planner | `planner@supplysphere.demo` |
| Quality | `quality@supplysphere.demo` |
| Finance | `finance@supplysphere.demo` |
| Supplier | `supplier@supplysphere.demo` |

**Demo password:** `Supply@123` for all listed accounts.

These credentials are intended only for the synthetic demo environment. Change or disable them before any real-world use.

## Architecture

- `apps/web`: Next.js App Router, TypeScript and responsive dashboard UI.
- `apps/api`: Express REST API, Prisma ORM, PostgreSQL, JWT access/refresh tokens and role/resource checks.
- `services/planning`: FastAPI/Pydantic MRP calculations and operational analytics.
- PostgreSQL is the system of record. The planning service is stateless and receives validated request payloads from the API; it does not maintain duplicate business records.

## Run locally

**Prerequisites:** Node.js 20+, Python 3.11+ and Docker.

1. Copy `.env.example` to `.env` and configure `DATABASE_URL` plus separate JWT secrets.
2. Start infrastructure: `docker compose up -d postgres redis`.
3. Install dependencies: `npm install`.
4. Generate Prisma Client and apply the schema: `npm run db:generate && npm run db:migrate`.
5. Seed demo data: `npm run db:seed`.
6. Start the API and web app in separate terminals: `npm run dev:api` and `npm run dev:web`.
7. Start the planning service: `cd services/planning && python -m venv .venv && pip install -r requirements.txt && uvicorn main:app --reload --port 8000`.

Local endpoints:

- Web: http://localhost:3000
- API: http://localhost:4000
- API docs: http://localhost:4000/docs
- Planning service docs: http://localhost:8000/docs

## Environment and security

See `.env.example` for the required configuration. Never commit real credentials. Production values belong in the hosting provider's secret manager. Keep database credentials and JWT signing keys server-side; do not expose them through `NEXT_PUBLIC_*` variables or frontend code.

## Testing and quality

- `npm test`: API/domain tests.
- `npm run lint`: TypeScript checks.
- `cd services/planning && pytest`: planning and analytics tests.
- GitHub Actions runs dependency installation, Prisma Client generation, TypeScript checks, Python tests and API tests on pushes and pull requests.

## API documentation

The Express API exposes OpenAPI documentation at `/docs` and the raw specification at `/openapi.json`. An importable Postman collection is available at `docs/SupplySphere.postman_collection.json`.

## Assessment coverage and implementation boundaries

The implementation maps to the 15 assessment themes: manufacturing UI; REST APIs; relational schema; role/resource access control and audit; explainable MRP; FastAPI analytics; transactional production workflow; CSV import/export and QR-ready item codes; Docker; domain ownership guidance; GitHub Actions; inventory/production regression tests; OpenAPI/Postman; cloud deployment configuration; and an incident runbook.

Some integrations are intentionally bounded and should not be mistaken for live third-party connections:

- Supplier and shipping integrations are sandbox-ready interfaces, not live external integrations.
- Barcode workflows support camera-capable browser input/manual code entry and item-code lookup.
- Forecasting is a transparent baseline, not a claim of trained machine-learning forecasting.
- Redis is included for local infrastructure; core synchronous workflows do not depend on it.
- Backups, restore drills, DNS and production monitoring still need to be configured and verified in the hosting account.

## Planning service deployment

The Cloudflare Worker entrypoint and PyWrangler configuration are under `services/planning`. The service still needs a PyWrangler build/deploy run before it has a public endpoint. Once deployed, configure `PLANNING_SERVICE_URL` in the API's server-side environment. For local development, the FastAPI service runs at http://localhost:8000.

## Incident playbook

See [docs/INCIDENT_RUNBOOK.md](docs/INCIDENT_RUNBOOK.md) for investigation steps covering stock mismatches, duplicate receipts, failed work orders, BOM mismatches, supplier delays and production backlogs.

## Deployment checklist

- [ ] Add the private Netlify runtime environment variables listed above.
- [ ] Trigger a fresh deploy after setting the variables.
- [ ] Verify sign-in for the demo roles and test database-backed workflows.
- [ ] Deploy the planning service and configure `PLANNING_SERVICE_URL`, if required for the assessment demo.
- [ ] Publish the verified build to the primary production URL.
- [ ] Configure and verify backups, restore procedure and production monitoring.
