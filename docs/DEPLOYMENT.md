# Hosted rollout checklist

## Current resources
- Netlify site: supply-sphere
- Deploy Preview: https://6b1a9da68bcb682e9537a53b--supply-sphere.netlify.app/
- Neon project: supplysphere-db, database supplysphere
- Cloudflare account subdomain: supplysphere.workers.dev (Python Worker not yet built/deployed)

The Deploy Preview contains the static web client and the bundled Express function. The Neon schema and demo records have been applied directly to the dedicated project.

## Activate the API
In Netlify project settings, create these **secret runtime variables**, scoped to Functions:
- DATABASE_URL: from Neon Console → Project → Connection Details → pooled connection string for database supplysphere.
- JWT_ACCESS_SECRET: generate a unique random value (at least 32 bytes of entropy).
- JWT_REFRESH_SECRET: generate a different unique random value.
- WEB_ORIGIN: public site origin, e.g. https://supply-sphere.netlify.app.

After saving the variables, trigger a new deploy. Validate:
- /health returns API liveness.
- /ready returns database readiness.
- /api/auth/login accepts a demo role account.
- /docs opens Swagger UI.

Demo accounts use password Supply@123:
admin@supplysphere.demo, procurement@supplysphere.demo, warehouse@supplysphere.demo, planner@supplysphere.demo, quality@supplysphere.demo, finance@supplysphere.demo, supplier@supplysphere.demo.

## Activate FastAPI planning
The repository includes:
- services/planning/main.py: FastAPI application.
- services/planning/worker.py: Cloudflare Python Workers ASGI entrypoint.
- services/planning/pyproject.toml and wrangler.toml: PyWrangler build configuration.

Run the documented Cloudflare Python Workers build with PyWrangler from a Cloudflare-enabled build environment, deploy the script supplysphere-planning, then add Netlify runtime variable PLANNING_SERVICE_URL to the deployed Worker URL. The Cloudflare account subdomain is already reserved as supplysphere.workers.dev.

## Production release
The current Netlify deploy is a public Deploy Preview, not a production release. Review it, set the required secret runtime variables, then publish the approved deploy from the Netlify dashboard. Enable production access only after the API/database smoke tests pass.

## Operations
Configure Neon backup retention and perform a restore drill before any real operational use. The repo contains a synthetic-data incident runbook. No production backup restore or live supplier/carrier integration is claimed.
