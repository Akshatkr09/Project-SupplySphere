import { describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "./index";

describe("SupplySphere API", () => {
  it("exposes a liveness endpoint", async () => {
    const response = await request(app).get("/health");
    expect(response.status).toBe(200);
    expect(response.body.status).toBe("ok");
  });
  it("blocks protected reads without a bearer token", async () => {
    const response = await request(app).get("/api/suppliers");
    expect(response.status).toBe(401);
    expect(response.body.error).toMatch(/authentication required/i);
  });
  it("returns a request correlation identifier", async () => {
    const response = await request(app).get("/health").set("x-request-id", "supply-test-123");
    expect(response.headers["x-request-id"]).toBe("supply-test-123");
  });
  it("publishes a valid OpenAPI document", async () => {
    const response = await request(app).get("/openapi.json");
    expect(response.status).toBe(200);
    expect(response.body.openapi).toBe("3.1.0");
    expect(response.body.paths["/api/goods-receipts"]).toBeDefined();
  });
});
