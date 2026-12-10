import serverless from "serverless-http";
import { app } from "../../apps/api/src/index";

export const handler = serverless(app, {
  binary: ["application/octet-stream", "application/pdf", "image/*"]
});
