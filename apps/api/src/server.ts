import { app } from "./index";

const port = Number(process.env.PORT || 4000);
const server = app.listen(port, "0.0.0.0", () => {
  console.log(JSON.stringify({ level: "info", message: "SupplySphere API listening", port }));
});

const shutdown = (signal: string) => {
  console.log(JSON.stringify({ level: "info", message: "Graceful shutdown", signal }));
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10000).unref();
};
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
