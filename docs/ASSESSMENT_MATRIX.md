# Project 15 implementation and evidence matrix

The supplied handbook requires 15 mandatory assessments. This matrix distinguishes implemented paths from demonstrator substitutes and follow-up work.

| # | Assessment | Implementation / evidence | Status |
|---|---|---|---|
| 01 | Manufacturing frontend | Responsive Next.js operations dashboard with module navigation, role views, tables, forms and status states. | Implemented |
| 02 | Manufacturing backend APIs | Express endpoints for suppliers, purchasing, receipts, stock, BOM, work orders, materials, quality and dispatch. | Implemented |
| 03 | Supply-chain database | PostgreSQL/Prisma domain schema, uniqueness, relations, indexes and ledger model. Initial bootstrap uses Prisma schema push; reviewed SQL migrations remain follow-up. | Partial |
| 04 | Industrial authorization | JWT login, refresh rotation/revocation, role checks, supplier-scoped PO list and audit trail. Plant-level and approval-limit policies are not modeled yet. | Partial |
| 05 | Python MRP and planning | Explainable single-level BOM explosion, reorder point and shortage calculation. No statistical forecast or capacity optimizer. | Partial |
| 06 | FastAPI operations analytics | Supplier on-time receipt rate, inventory lot age buckets and production yield endpoints. Downtime and fulfillment dashboards remain limited. | Partial |
| 07 | Production workflow engine | BOM, serializable material reservation, release, material issue, output batch, quality hold/release and dispatch gating. | Implemented |
| 08 | Supply-chain integrations | Validated CSV import/export and SKU scan/lookup; supplier/shipping interfaces are demonstrator boundaries, not live provider connections. | Partial |
| 09 | Docker manufacturing stack | Compose includes web, API, FastAPI, PostgreSQL and Redis with persistent volumes and health checks for core dependencies. No separate worker is used by the synchronous MVP. | Implemented for MVP |
| 10 | Git domain governance | Domain CODEOWNERS suggestions and commit history; branch protection/review enforcement still requires repository configuration. | Partial |
| 11 | Manufacturing CI/CD | GitHub Actions runs Node checks, API/domain tests and Python tests. Deployment approval gates and security scans still need hosted setup. | Partial |
| 12 | Inventory and production testing | Domain arithmetic, API auth/health/OpenAPI tests, FastAPI MRP/analytics tests. Database concurrency integration and Playwright flows need expansion. | Partial |
| 13 | Manufacturing API documentation | OpenAPI JSON, Swagger UI route and Postman collection. | Implemented |
| 14 | Manufacturing deployment | Render services + Neon PostgreSQL target, readiness endpoints and secret configuration; backup/restore evidence depends on hosted operations. | Pending verification |
| 15 | Manufacturing incident simulation | Runbook for stock mismatch, failed work order, BOM issue, supplier delay, duplicate receipt and backlog. A recorded live incident drill remains to demonstrate. | Partial |

## Operational assumptions and limitations
- The environment uses synthetic demonstration records only.
- Supplier and carrier interactions are not presented as live external integrations.
- MRP is demand-driven, single-level and transparent; active reservations are not deducted in the baseline calculation.
- Inventory aging is receipt-lot age before FIFO depletion allocation, not the aged value of remaining stock.
- Backups and restore drills must be configured and verified in Neon; this repo does not claim a restore was run.
- Demo password `Supply@123` is only for a training/demo workspace. Replace or disable seeded users before real operations.
