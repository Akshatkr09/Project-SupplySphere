# Netlify deployment

The frontend is published as a static Next.js export and the Express application is bundled as a Netlify Function via `serverless-http`. Rewrites preserve the Express `/api/*` route paths. Configure database and JWT secrets as Netlify runtime environment variables. FastAPI remains a separate service and is called via `PLANNING_SERVICE_URL`.
