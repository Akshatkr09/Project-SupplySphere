import express, { Request, Response, NextFunction, RequestHandler } from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { randomBytes, createHash, randomUUID } from "crypto";
import { PrismaClient, Prisma } from "@prisma/client";
import { z } from "zod";

const prisma = new PrismaClient();
const app = express();
const PORT = Number(process.env.PORT || 4000);
const ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || "local-only-change-this-access-secret";
const REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || "local-only-change-this-refresh-secret";
const ACCESS_TTL = process.env.ACCESS_TOKEN_TTL || "20m";
const REFRESH_DAYS = Number(process.env.REFRESH_TOKEN_TTL_DAYS || 14);
const PLANNING_URL = process.env.PLANNING_SERVICE_URL || "http://localhost:8000";
const WEB_ORIGIN = process.env.WEB_ORIGIN || "http://localhost:3000";

app.use(helmet());
app.use(cors({ origin: WEB_ORIGIN.split(",").map((v) => v.trim()), credentials: true }));
app.use(express.json({ limit: "1mb" }));
app.use((req, res, next) => {
  res.setHeader("X-Request-Id", req.header("x-request-id") || randomUUID());
  next();
});

type AuthedRequest = Request & { user?: { id: string; role: string; supplierId: string | null; name: string; email: string } };
const asyncRoute = (fn: (req: AuthedRequest, res: Response) => Promise<unknown>): RequestHandler =>
  (req, res, next): void => {
    void Promise.resolve(fn(req as AuthedRequest, res)).catch(next);
  };

const requireAuth = asyncRoute(async (req, res) => {
  const header = req.header("authorization");
  if (!header?.startsWith("Bearer ")) return res.status(401).json({ error: "Authentication required" });
  try {
    const decoded = jwt.verify(header.slice(7), ACCESS_SECRET) as { sub: string };
    const user = await prisma.user.findUnique({ where: { id: decoded.sub } });
    if (!user) return res.status(401).json({ error: "Session is no longer valid" });
    req.user = { id: user.id, role: user.role, supplierId: user.supplierId, name: user.name, email: user.email };
    return undefined;
  } catch {
    return res.status(401).json({ error: "Session expired or invalid" });
  }
});
const allow = (...roles: string[]): RequestHandler => (req, res, next): void => {
  const authed = req as AuthedRequest;
  if (!authed.user || !roles.includes(authed.user.role)) {
    res.status(403).json({ error: "You do not have permission for this action" });
    return;
  }
  next();
};
const audit = (tx: Prisma.TransactionClient | PrismaClient, userId: string, action: string, entity: string, entityId: string, details?: unknown) =>
  tx.auditLog.create({ data: { userId, action, entity, entityId, details: details as Prisma.InputJsonValue | undefined } });
const tokenHash = (value: string) => createHash("sha256").update(value).digest("hex");
const signAccess = (user: { id: string; role: string; supplierId: string | null }) =>
  jwt.sign({ sub: user.id, role: user.role }, ACCESS_SECRET, { expiresIn: ACCESS_TTL as jwt.SignOptions["expiresIn"] });
const createSession = async (user: { id: string; role: string; supplierId: string | null }) => {
  const refreshToken = randomBytes(48).toString("hex");
  await prisma.refreshToken.create({
    data: { userId: user.id, tokenHash: tokenHash(refreshToken), expiresAt: new Date(Date.now() + REFRESH_DAYS * 86400000) }
  });
  return { accessToken: signAccess(user), refreshToken };
};
const numberValue = z.coerce.number().finite().positive();
const textValue = z.string().trim().min(1).max(200);

app.get("/health", (_req, res) => res.json({ status: "ok", service: "supplysphere-api", timestamp: new Date().toISOString() }));
app.get("/ready", asyncRoute(async (_req, res) => {
  await prisma.$queryRaw`SELECT 1`;
  res.json({ status: "ready", database: "connected" });
}));
app.post("/api/auth/login", rateLimit({ windowMs: 15 * 60 * 1000, limit: 12, standardHeaders: true, legacyHeaders: false }), asyncRoute(async (req, res) => {
  const input = z.object({ email: z.string().email(), password: z.string().min(1) }).safeParse(req.body);
  if (!input.success) return res.status(400).json({ error: "Enter a valid email and password" });
  const user = await prisma.user.findUnique({ where: { email: input.data.email.toLowerCase() } });
  if (!user || !(await bcrypt.compare(input.data.password, user.passwordHash))) return res.status(401).json({ error: "Email or password is incorrect" });
  const session = await createSession(user);
  res.json({ ...session, user: { id: user.id, name: user.name, email: user.email, role: user.role, supplierId: user.supplierId } });
}));
app.post("/api/auth/refresh", asyncRoute(async (req, res) => {
  const input = z.object({ refreshToken: z.string().min(20) }).safeParse(req.body);
  if (!input.success) return res.status(400).json({ error: "Refresh token is required" });
  const token = await prisma.refreshToken.findUnique({ where: { tokenHash: tokenHash(input.data.refreshToken) }, include: { user: true } });
  if (!token || token.revokedAt || token.expiresAt < new Date()) return res.status(401).json({ error: "Refresh session expired. Sign in again." });
  const next = await prisma.$transaction(async (tx) => {
    await tx.refreshToken.update({ where: { id: token.id }, data: { revokedAt: new Date() } });
    const refreshToken = randomBytes(48).toString("hex");
    await tx.refreshToken.create({ data: { userId: token.userId, tokenHash: tokenHash(refreshToken), expiresAt: new Date(Date.now() + REFRESH_DAYS * 86400000) } });
    return { accessToken: signAccess(token.user), refreshToken };
  });
  res.json({ ...next, user: { id: token.user.id, name: token.user.name, email: token.user.email, role: token.user.role, supplierId: token.user.supplierId } });
}));
app.post("/api/auth/logout", requireAuth, asyncRoute(async (req, res) => {
  const input = z.object({ refreshToken: z.string().optional() }).safeParse(req.body);
  if (input.success && input.data.refreshToken) await prisma.refreshToken.updateMany({ where: { userId: req.user!.id, tokenHash: tokenHash(input.data.refreshToken), revokedAt: null }, data: { revokedAt: new Date() } });
  await prisma.refreshToken.updateMany({ where: { userId: req.user!.id, revokedAt: null }, data: { revokedAt: new Date() } });
  res.json({ message: "Signed out" });
}));
app.get("/api/auth/me", requireAuth, asyncRoute(async (req, res) => res.json({ user: req.user })));

app.get("/api/dashboard/summary", requireAuth, asyncRoute(async (_req, res) => {
  const [suppliers, openOrders, lowStock, openWorkOrders, heldBatches, readyDispatches] = await Promise.all([
    prisma.supplier.count({ where: { active: true } }),
    prisma.purchaseOrder.count({ where: { status: { in: ["SUBMITTED", "APPROVED", "PART_RECEIVED"] } } }),
    prisma.item.findMany({ include: { ledger: true }, take: 100 }),
    prisma.workOrder.count({ where: { status: { in: ["DRAFT", "RELEASED", "IN_PROGRESS"] } } }),
    prisma.productionBatch.count({ where: { status: "HOLD" } }),
    prisma.dispatch.count({ where: { status: "READY" } })
  ]);
  const stock = lowStock.map((item) => ({ id: item.id, sku: item.sku, name: item.name, onHand: item.ledger.reduce((n, row) => n + row.quantityDelta, 0), reorderPoint: item.reorderPoint })).filter((i) => i.onHand <= i.reorderPoint);
  res.json({ suppliers, openOrders, lowStock: stock.length, lowStockItems: stock, openWorkOrders, heldBatches, readyDispatches });
}));

app.get("/api/suppliers", requireAuth, allow("ADMIN", "PROCUREMENT", "FINANCE"), asyncRoute(async (_req, res) => res.json(await prisma.supplier.findMany({ orderBy: { name: "asc" } }))));
app.post("/api/suppliers", requireAuth, allow("ADMIN", "PROCUREMENT"), asyncRoute(async (req, res) => {
  const s = z.object({ code: textValue, name: textValue, contactName: textValue, email: z.string().email(), phone: textValue, leadTimeDays: z.coerce.number().int().min(0).max(365).default(7) }).safeParse(req.body);
  if (!s.success) return res.status(400).json({ error: "Invalid supplier details", details: s.error.flatten() });
  const supplier = await prisma.supplier.create({ data: s.data });
  await audit(prisma, req.user!.id, "CREATE", "Supplier", supplier.id);
  res.status(201).json(supplier);
}));
app.patch("/api/suppliers/:id", requireAuth, allow("ADMIN", "PROCUREMENT"), asyncRoute(async (req, res) => {
  const input = z.object({ name: textValue.optional(), contactName: textValue.optional(), email: z.string().email().optional(), phone: textValue.optional(), leadTimeDays: z.coerce.number().int().min(0).max(365).optional(), active: z.boolean().optional() }).safeParse(req.body);
  if (!input.success) return res.status(400).json({ error: "Invalid supplier update" });
  const supplier = await prisma.supplier.update({ where: { id: req.params.id }, data: input.data });
  await audit(prisma, req.user!.id, "UPDATE", "Supplier", supplier.id);
  res.json(supplier);
}));

app.get("/api/warehouses", requireAuth, asyncRoute(async (_req, res) => res.json(await prisma.warehouse.findMany({ where: { active: true }, orderBy: { name: "asc" } }))));
app.post("/api/warehouses", requireAuth, allow("ADMIN", "WAREHOUSE"), asyncRoute(async (req, res) => {
  const s = z.object({ code: textValue, name: textValue, location: textValue }).safeParse(req.body);
  if (!s.success) return res.status(400).json({ error: "Enter warehouse code, name and location" });
  res.status(201).json(await prisma.warehouse.create({ data: s.data }));
}));
app.get("/api/items", requireAuth, asyncRoute(async (_req, res) => res.json(await prisma.item.findMany({ orderBy: { sku: "asc" }, take: 200 }))));
app.post("/api/items", requireAuth, allow("ADMIN", "PROCUREMENT", "WAREHOUSE", "PLANNER"), asyncRoute(async (req, res) => {
  const s = z.object({ sku: textValue, name: textValue, unit: textValue.default("pcs"), reorderPoint: z.coerce.number().min(0).default(0), isFinishedGood: z.boolean().default(false) }).safeParse(req.body);
  if (!s.success) return res.status(400).json({ error: "Invalid item details", details: s.error.flatten() });
  const item = await prisma.item.create({ data: s.data });
  await audit(prisma, req.user!.id, "CREATE", "Item", item.id);
  res.status(201).json(item);
}));
app.get("/api/items/lookup/:sku", requireAuth, asyncRoute(async (req, res) => {
  const item = await prisma.item.findUnique({ where: { sku: req.params.sku } });
  if (!item) return res.status(404).json({ error: "Item code was not found" });
  res.json(item);
}));

app.get("/api/purchase-orders", requireAuth, asyncRoute(async (req, res) => {
  const where = req.user!.role === "SUPPLIER" ? { supplierId: req.user!.supplierId || "__none__" } : {};
  const rows = await prisma.purchaseOrder.findMany({ where, include: { supplier: true, lines: { include: { item: true } } }, orderBy: { createdAt: "desc" }, take: 200 });
  res.json(rows);
}));
app.post("/api/purchase-orders", requireAuth, allow("ADMIN", "PROCUREMENT"), asyncRoute(async (req, res) => {
  const s = z.object({ poNumber: textValue, supplierId: textValue, expectedAt: z.string().datetime(), notes: z.string().max(500).optional(), lines: z.array(z.object({ itemId: textValue, quantity: numberValue, unitPrice: z.coerce.number().min(0) })).min(1) }).safeParse(req.body);
  if (!s.success) return res.status(400).json({ error: "Check the purchase order fields and at least one line item", details: s.error.flatten() });
  const result = await prisma.purchaseOrder.create({ data: { ...s.data, expectedAt: new Date(s.data.expectedAt), lines: { create: s.data.lines } }, include: { supplier: true, lines: { include: { item: true } } } });
  await audit(prisma, req.user!.id, "CREATE", "PurchaseOrder", result.id, { poNumber: result.poNumber });
  res.status(201).json(result);
}));
app.patch("/api/purchase-orders/:id/status", requireAuth, allow("ADMIN", "PROCUREMENT", "FINANCE"), asyncRoute(async (req, res) => {
  const input = z.object({ status: z.enum(["SUBMITTED", "APPROVED", "CANCELLED"]) }).safeParse(req.body);
  if (!input.success) return res.status(400).json({ error: "Unsupported purchase order transition" });
  const order = await prisma.purchaseOrder.update({ where: { id: req.params.id }, data: { status: input.data.status } });
  await audit(prisma, req.user!.id, "STATUS_CHANGE", "PurchaseOrder", order.id, { status: order.status });
  res.json(order);
}));

app.post("/api/goods-receipts", requireAuth, allow("ADMIN", "WAREHOUSE"), asyncRoute(async (req, res) => {
  const s = z.object({ receiptNumber: textValue, purchaseOrderId: textValue, warehouseId: textValue, idempotencyKey: textValue, lines: z.array(z.object({ itemId: textValue, quantity: numberValue, unitCost: z.coerce.number().min(0) })).min(1) }).safeParse(req.body);
  if (!s.success) return res.status(400).json({ error: "Invalid goods receipt", details: s.error.flatten() });
  const prior = await prisma.goodsReceipt.findUnique({ where: { idempotencyKey: s.data.idempotencyKey } });
  if (prior) return res.json({ ...prior, duplicate: true });
  try {
    const receipt = await prisma.$transaction(async (tx) => {
      const order = await tx.purchaseOrder.findUnique({ where: { id: s.data.purchaseOrderId }, include: { lines: true } });
      if (!order || order.status === "CANCELLED" || order.status === "DRAFT") throw new Error("Purchase order must be submitted or approved before receiving");
      const warehouse = await tx.warehouse.findUnique({ where: { id: s.data.warehouseId } });
      if (!warehouse) throw new Error("Warehouse not found");
      for (const line of s.data.lines) {
        const poLine = order.lines.find((x) => x.itemId === line.itemId);
        if (!poLine) throw new Error("Receipt contains an item not present on the purchase order");
        const already = await tx.receiptLine.aggregate({ where: { itemId: line.itemId, receipt: { purchaseOrderId: order.id } }, _sum: { quantity: true } });
        if ((already._sum.quantity || 0) + line.quantity > poLine.quantity + 0.0001) throw new Error("Receipt quantity exceeds the outstanding purchase order quantity");
      }
      const row = await tx.goodsReceipt.create({ data: { receiptNumber: s.data.receiptNumber, purchaseOrderId: order.id, warehouseId: warehouse.id, idempotencyKey: s.data.idempotencyKey, lines: { create: s.data.lines } }, include: { lines: { include: { item: true } }, warehouse: true } });
      for (const line of s.data.lines) await tx.stockLedger.create({ data: { itemId: line.itemId, warehouseId: warehouse.id, type: "RECEIPT", quantityDelta: line.quantity, reference: row.receiptNumber, note: "Goods receipt posted" } });
      const all = await tx.purchaseOrderLine.findMany({ where: { purchaseOrderId: order.id } });
      let fullyReceived = true;
      for (const poLine of all) {
        const received = await tx.receiptLine.aggregate({ where: { itemId: poLine.itemId, receipt: { purchaseOrderId: order.id } }, _sum: { quantity: true } });
        if ((received._sum.quantity || 0) < poLine.quantity - 0.0001) fullyReceived = false;
      }
      await tx.purchaseOrder.update({ where: { id: order.id }, data: { status: fullyReceived ? "RECEIVED" : "PART_RECEIVED" } });
      await audit(tx, req.user!.id, "POST_RECEIPT", "GoodsReceipt", row.id, { receiptNumber: row.receiptNumber });
      return row;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    res.status(201).json(receipt);
  } catch (error) {
    res.status(409).json({ error: error instanceof Error ? error.message : "Could not post receipt" });
  }
}));

app.get("/api/inventory/stock", requireAuth, asyncRoute(async (_req, res) => {
  const [items, warehouses, ledger, reservations] = await Promise.all([
    prisma.item.findMany({ orderBy: { sku: "asc" } }),
    prisma.warehouse.findMany({ where: { active: true } }),
    prisma.stockLedger.findMany(),
    prisma.materialReservation.findMany({ where: { status: "ACTIVE" } })
  ]);
  const rows = items.flatMap((item) => warehouses.map((warehouse) => {
    const onHand = ledger.filter((x) => x.itemId === item.id && x.warehouseId === warehouse.id).reduce((n, x) => n + x.quantityDelta, 0);
    const reserved = reservations.filter((x) => x.itemId === item.id).reduce((n, x) => n + x.quantity, 0);
    return { itemId: item.id, sku: item.sku, item: item.name, unit: item.unit, warehouseId: warehouse.id, warehouse: warehouse.name, onHand, reserved, available: onHand - reserved, reorderPoint: item.reorderPoint, lowStock: onHand - reserved <= item.reorderPoint };
  })).filter((row) => row.onHand || row.reserved);
  res.json(rows);
}));
app.get("/api/inventory/ledger", requireAuth, asyncRoute(async (_req, res) => res.json(await prisma.stockLedger.findMany({ include: { item: true, warehouse: true }, orderBy: { createdAt: "desc" }, take: 500 }))));
app.post("/api/inventory/adjustments", requireAuth, allow("ADMIN", "WAREHOUSE", "FINANCE"), asyncRoute(async (req, res) => {
  const s = z.object({ itemId: textValue, warehouseId: textValue, quantityDelta: z.coerce.number().finite().refine((v) => v !== 0), reason: textValue }).safeParse(req.body);
  if (!s.success) return res.status(400).json({ error: "Enter an item, warehouse, non-zero adjustment and reason" });
  const row = await prisma.$transaction(async (tx) => {
    const item = await tx.item.findUnique({ where: { id: s.data.itemId } });
    const wh = await tx.warehouse.findUnique({ where: { id: s.data.warehouseId } });
    if (!item || !wh) throw new Error("Item or warehouse not found");
    const current = await tx.stockLedger.aggregate({ where: { itemId: item.id, warehouseId: wh.id }, _sum: { quantityDelta: true } });
    if ((current._sum.quantityDelta || 0) + s.data.quantityDelta < 0) throw new Error("Adjustment would make stock negative");
    const stock = await tx.stockLedger.create({ data: { itemId: item.id, warehouseId: wh.id, type: "ADJUSTMENT", quantityDelta: s.data.quantityDelta, reference: "ADJ-" + Date.now(), note: s.data.reason } });
    await audit(tx, req.user!.id, "STOCK_ADJUSTMENT", "StockLedger", stock.id, { reason: s.data.reason, quantityDelta: s.data.quantityDelta });
    return stock;
  });
  res.status(201).json(row);
}));

app.get("/api/boms", requireAuth, allow("ADMIN", "PLANNER", "FINANCE"), asyncRoute(async (_req, res) => res.json(await prisma.bom.findMany({ include: { productItem: true, lines: { include: { item: true } } }, orderBy: { code: "asc" } }))));
app.post("/api/boms", requireAuth, allow("ADMIN", "PLANNER"), asyncRoute(async (req, res) => {
  const s = z.object({ code: textValue, productItemId: textValue, version: z.coerce.number().int().positive().default(1), lines: z.array(z.object({ itemId: textValue, quantityPerUnit: numberValue })).min(1) }).safeParse(req.body);
  if (!s.success) return res.status(400).json({ error: "Provide a product and at least one component" });
  const row = await prisma.bom.create({ data: { code: s.data.code, productItemId: s.data.productItemId, version: s.data.version, lines: { create: s.data.lines } }, include: { productItem: true, lines: { include: { item: true } } } });
  await audit(prisma, req.user!.id, "CREATE", "BOM", row.id);
  res.status(201).json(row);
}));
app.get("/api/work-orders", requireAuth, allow("ADMIN", "PLANNER", "WAREHOUSE", "QUALITY", "FINANCE"), asyncRoute(async (_req, res) => res.json(await prisma.workOrder.findMany({ include: { bom: { include: { productItem: true, lines: { include: { item: true } } } }, reservations: true, batches: true }, orderBy: { createdAt: "desc" } }))));
app.post("/api/work-orders", requireAuth, allow("ADMIN", "PLANNER"), asyncRoute(async (req, res) => {
  const s = z.object({ workOrderNumber: textValue, bomId: textValue, plannedQuantity: numberValue }).safeParse(req.body);
  if (!s.success) return res.status(400).json({ error: "Invalid work order details" });
  const row = await prisma.workOrder.create({ data: s.data, include: { bom: { include: { productItem: true, lines: { include: { item: true } } } } } });
  await audit(prisma, req.user!.id, "CREATE", "WorkOrder", row.id);
  res.status(201).json(row);
}));
app.post("/api/work-orders/:id/release", requireAuth, allow("ADMIN", "PLANNER"), asyncRoute(async (req, res) => {
  try {
    const row = await prisma.$transaction(async (tx) => {
      const wo = await tx.workOrder.findUnique({ where: { id: req.params.id }, include: { bom: { include: { lines: true } } } });
      if (!wo || wo.status !== "DRAFT") throw new Error("Only a draft work order can be released");
      for (const line of wo.bom.lines) {
        const stock = await tx.stockLedger.aggregate({ where: { itemId: line.itemId }, _sum: { quantityDelta: true } });
        const reserved = await tx.materialReservation.aggregate({ where: { itemId: line.itemId, status: "ACTIVE" }, _sum: { quantity: true } });
        const needed = line.quantityPerUnit * wo.plannedQuantity;
        const available = (stock._sum.quantityDelta || 0) - (reserved._sum.quantity || 0);
        if (available + 0.0001 < needed) throw new Error("Insufficient available stock for one or more BOM components");
        await tx.materialReservation.create({ data: { workOrderId: wo.id, itemId: line.itemId, quantity: needed } });
      }
      const updated = await tx.workOrder.update({ where: { id: wo.id }, data: { status: "RELEASED" }, include: { bom: { include: { productItem: true, lines: { include: { item: true } } } }, reservations: true } });
      await audit(tx, req.user!.id, "RELEASE", "WorkOrder", wo.id, { plannedQuantity: wo.plannedQuantity });
      return updated;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    res.json(row);
  } catch (e) { res.status(409).json({ error: e instanceof Error ? e.message : "Work order release failed; retry after checking stock" }); }
}));
app.post("/api/work-orders/:id/consume", requireAuth, allow("ADMIN", "PLANNER", "WAREHOUSE"), asyncRoute(async (req, res) => {
  try {
    const rows = await prisma.$transaction(async (tx) => {
      const wo = await tx.workOrder.findUnique({ where: { id: req.params.id }, include: { reservations: true } });
      if (!wo || !["RELEASED", "IN_PROGRESS"].includes(wo.status)) throw new Error("Work order must be released before material issue");
      const warehouseId = z.string().parse(req.body.warehouseId);
      const active = wo.reservations.filter((r) => r.status === "ACTIVE");
      for (const r of active) {
        const current = await tx.stockLedger.aggregate({ where: { itemId: r.itemId, warehouseId }, _sum: { quantityDelta: true } });
        if ((current._sum.quantityDelta || 0) < r.quantity) throw new Error("Selected warehouse does not have enough stock for a reserved component");
        await tx.stockLedger.create({ data: { itemId: r.itemId, warehouseId, type: "ISSUE", quantityDelta: -r.quantity, reference: wo.workOrderNumber, note: "Material issued to production" } });
        await tx.materialReservation.update({ where: { id: r.id }, data: { status: "CONSUMED" } });
      }
      await tx.workOrder.update({ where: { id: wo.id }, data: { status: "IN_PROGRESS" } });
      await audit(tx, req.user!.id, "MATERIAL_ISSUE", "WorkOrder", wo.id);
      return active;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    res.json({ message: "Reserved materials issued to production", count: rows.length });
  } catch (e) { res.status(409).json({ error: e instanceof Error ? e.message : "Material issue failed" }); }
}));
app.post("/api/work-orders/:id/complete", requireAuth, allow("ADMIN", "PLANNER"), asyncRoute(async (req, res) => {
  const s = z.object({ quantity: numberValue, batchNumber: textValue }).safeParse(req.body);
  if (!s.success) return res.status(400).json({ error: "Enter a positive output quantity and batch number" });
  try {
    const batch = await prisma.$transaction(async (tx) => {
      const wo = await tx.workOrder.findUnique({ where: { id: req.params.id }, include: { bom: true } });
      if (!wo || !["IN_PROGRESS", "RELEASED"].includes(wo.status)) throw new Error("Work order is not active");
      if (s.data.quantity + wo.completedQuantity > wo.plannedQuantity + 0.0001) throw new Error("Output cannot exceed the planned work order quantity");
      const row = await tx.productionBatch.create({ data: { batchNumber: s.data.batchNumber, workOrderId: wo.id, itemId: wo.bom.productItemId, quantity: s.data.quantity, status: "HOLD" } });
      const warehouse = await tx.warehouse.findFirst({ where: { active: true }, orderBy: { createdAt: "asc" } });
      if (!warehouse) throw new Error("Create an active warehouse before receiving production output");
      await tx.stockLedger.create({ data: { itemId: wo.bom.productItemId, warehouseId: warehouse.id, type: "PRODUCTION_OUTPUT", quantityDelta: s.data.quantity, reference: row.batchNumber, note: "New production batch on quality hold" } });
      const nextCompleted = wo.completedQuantity + s.data.quantity;
      await tx.workOrder.update({ where: { id: wo.id }, data: { completedQuantity: nextCompleted, status: nextCompleted >= wo.plannedQuantity ? "COMPLETED" : "IN_PROGRESS" } });
      await audit(tx, req.user!.id, "OUTPUT_RECEIVED", "ProductionBatch", row.id);
      return row;
    });
    res.status(201).json(batch);
  } catch (e) { res.status(409).json({ error: e instanceof Error ? e.message : "Could not record production output" }); }
}));
app.get("/api/batches", requireAuth, allow("ADMIN", "PLANNER", "QUALITY", "WAREHOUSE", "FINANCE"), asyncRoute(async (_req, res) => res.json(await prisma.productionBatch.findMany({ include: { item: true, workOrder: true, inspection: true }, orderBy: { producedAt: "desc" } }))));
app.post("/api/batches/:id/inspection", requireAuth, allow("ADMIN", "QUALITY"), asyncRoute(async (req, res) => {
  const s = z.object({ result: z.enum(["PASSED", "FAILED"]), inspectorName: textValue, notes: z.string().max(500).optional() }).safeParse(req.body);
  if (!s.success) return res.status(400).json({ error: "Choose pass or fail and enter the inspector name" });
  const row = await prisma.$transaction(async (tx) => {
    const batch = await tx.productionBatch.findUnique({ where: { id: req.params.id } });
    if (!batch || batch.status === "DISPATCHED") throw new Error("Batch cannot be inspected in its current state");
    const inspection = await tx.qualityInspection.upsert({ where: { batchId: batch.id }, create: { batchId: batch.id, ...s.data }, update: { ...s.data, inspectedAt: new Date() } });
    await tx.productionBatch.update({ where: { id: batch.id }, data: { status: s.data.result === "PASSED" ? "RELEASED" : "HOLD" } });
    await audit(tx, req.user!.id, "QUALITY_INSPECTION", "ProductionBatch", batch.id, { result: s.data.result });
    return inspection;
  });
  res.status(201).json(row);
}));

app.get("/api/dispatches", requireAuth, allow("ADMIN", "PLANNER", "WAREHOUSE", "FINANCE"), asyncRoute(async (_req, res) => res.json(await prisma.dispatch.findMany({ include: { lines: { include: { item: true } } }, orderBy: { createdAt: "desc" } }))));
app.post("/api/dispatches", requireAuth, allow("ADMIN", "WAREHOUSE", "FINANCE"), asyncRoute(async (req, res) => {
  const s = z.object({ dispatchNumber: textValue, customerName: textValue, lines: z.array(z.object({ batchId: textValue, itemId: textValue, quantity: numberValue })).min(1) }).safeParse(req.body);
  if (!s.success) return res.status(400).json({ error: "Enter a customer and at least one dispatch line" });
  try {
    const row = await prisma.$transaction(async (tx) => {
      for (const line of s.data.lines) {
        const batch = await tx.productionBatch.findUnique({ where: { id: line.batchId }, include: { item: true } });
        if (!batch || batch.status !== "RELEASED" || batch.itemId !== line.itemId) throw new Error("Only quality-released batches of the selected item can be dispatched");
        const dispatched = await tx.dispatchLine.aggregate({ where: { batchId: batch.id, dispatch: { status: { in: ["READY", "DISPATCHED"] } } }, _sum: { quantity: true } });
        if ((dispatched._sum.quantity || 0) + line.quantity > batch.quantity + 0.0001) throw new Error("Dispatch quantity exceeds available batch output");
      }
      const dispatch = await tx.dispatch.create({ data: { dispatchNumber: s.data.dispatchNumber, customerName: s.data.customerName, status: "READY", lines: { create: s.data.lines } }, include: { lines: { include: { item: true } } } });
      await audit(tx, req.user!.id, "CREATE", "Dispatch", dispatch.id);
      return dispatch;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    res.status(201).json(row);
  } catch (e) { res.status(409).json({ error: e instanceof Error ? e.message : "Dispatch could not be created" }); }
}));
app.post("/api/dispatches/:id/ship", requireAuth, allow("ADMIN", "WAREHOUSE", "FINANCE"), asyncRoute(async (req, res) => {
  const input = z.object({ trackingReference: z.string().max(100).optional() }).safeParse(req.body);
  if (!input.success) return res.status(400).json({ error: "Invalid tracking reference" });
  try {
    const row = await prisma.$transaction(async (tx) => {
      const dispatch = await tx.dispatch.findUnique({ where: { id: req.params.id }, include: { lines: true } });
      if (!dispatch || dispatch.status !== "READY") throw new Error("Only a ready dispatch can be shipped");
      for (const line of dispatch.lines) {
        const batch = await tx.productionBatch.findUnique({ where: { id: line.batchId } });
        if (!batch || batch.status !== "RELEASED") throw new Error("A dispatch batch is no longer released");
        const wh = await tx.warehouse.findFirst({ where: { active: true } });
        if (!wh) throw new Error("No active warehouse found");
        const onHand = await tx.stockLedger.aggregate({ where: { itemId: line.itemId, warehouseId: wh.id }, _sum: { quantityDelta: true } });
        if ((onHand._sum.quantityDelta || 0) < line.quantity) throw new Error("Insufficient finished goods stock");
        await tx.stockLedger.create({ data: { itemId: line.itemId, warehouseId: wh.id, type: "DISPATCH", quantityDelta: -line.quantity, reference: dispatch.dispatchNumber } });
        await tx.productionBatch.update({ where: { id: batch.id }, data: { status: "DISPATCHED" } });
      }
      const updated = await tx.dispatch.update({ where: { id: dispatch.id }, data: { status: "DISPATCHED", trackingReference: input.data.trackingReference }, include: { lines: true } });
      await audit(tx, req.user!.id, "SHIP", "Dispatch", dispatch.id);
      return updated;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    res.json(row);
  } catch (e) { res.status(409).json({ error: e instanceof Error ? e.message : "Dispatch failed" }); }
}));

app.post("/api/planning/mrp", requireAuth, allow("ADMIN", "PLANNER", "PROCUREMENT"), asyncRoute(async (req, res) => {
  const s = z.object({ demand: z.array(z.object({ itemId: textValue, quantity: numberValue, dueDate: z.string().optional() })).min(1), safetyStock: z.number().min(0).default(0) }).safeParse(req.body);
  if (!s.success) return res.status(400).json({ error: "Provide at least one demand line" });
  const [items, boms, stock] = await Promise.all([prisma.item.findMany(), prisma.bom.findMany({ where: { active: true }, include: { lines: true } }), prisma.stockLedger.findMany()]);
  const payload = { demand: s.data.demand, safety_stock: s.data.safetyStock, items: items.map((i) => ({ id: i.id, sku: i.sku, name: i.name, is_finished_good: i.isFinishedGood, on_hand: stock.filter((x) => x.itemId === i.id).reduce((n, x) => n + x.quantityDelta, 0), reorder_point: i.reorderPoint })), boms: boms.map((b) => ({ product_item_id: b.productItemId, components: b.lines.map((l) => ({ item_id: l.itemId, quantity_per_unit: l.quantityPerUnit })) })) };
  const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(PLANNING_URL + "/mrp/calculate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload), signal: controller.signal });
    if (!response.ok) return res.status(502).json({ error: "Planning service returned an error", status: response.status });
    res.json(await response.json());
  } catch { res.status(503).json({ error: "Planning service is unavailable. Check its deployment and PLANNING_SERVICE_URL." }); }
  finally { clearTimeout(timer); }
}));
app.get("/api/analytics/supplier-performance", requireAuth, allow("ADMIN", "PROCUREMENT", "FINANCE"), asyncRoute(async (_req, res) => {
  const suppliers = await prisma.supplier.findMany({ include: { purchaseOrders: { include: { receipts: true } } } });
  const payload = { suppliers: suppliers.map((s) => ({ name: s.name, lead_time_days: s.leadTimeDays, orders: s.purchaseOrders.map((p) => ({ expected_at: p.expectedAt.toISOString(), received_at: p.receipts[0]?.receivedAt.toISOString() || null })) })) };
  const response = await fetch(PLANNING_URL + "/analytics/supplier-performance", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload), signal: AbortSignal.timeout(8000) });
  if (!response.ok) return res.status(502).json({ error: "Analytics service failed" });
  res.json(await response.json());
}));
app.get("/api/audit-logs", requireAuth, allow("ADMIN", "FINANCE"), asyncRoute(async (_req, res) => res.json(await prisma.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 100 }))));


app.get("/api/analytics/inventory-aging", requireAuth, allow("ADMIN", "WAREHOUSE", "FINANCE"), asyncRoute(async (_req, res) => {
  const lines = await prisma.receiptLine.findMany({ include: { item: true, receipt: true } });
  const payload = { lots: lines.map((line) => ({ item: line.item.name, sku: line.item.sku, quantity: line.quantity, received_at: line.receipt.receivedAt.toISOString().slice(0, 10) })) };
  const response = await fetch(PLANNING_URL + "/analytics/inventory-aging", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload), signal: AbortSignal.timeout(8000) });
  if (!response.ok) return res.status(502).json({ error: "Inventory aging analytics failed" });
  res.json({ ...await response.json(), note: "Receipt-lot age before FIFO depletion allocation; use the stock ledger for current on-hand." });
}));
app.get("/api/analytics/production-yield", requireAuth, allow("ADMIN", "PLANNER", "QUALITY", "FINANCE"), asyncRoute(async (_req, res) => {
  const batches = await prisma.productionBatch.findMany({ include: { inspection: true } });
  const produced = batches.reduce((sum, batch) => sum + batch.quantity, 0);
  const accepted = batches.filter((batch) => batch.inspection?.result === "PASSED").reduce((sum, batch) => sum + batch.quantity, 0);
  const rejected = batches.filter((batch) => batch.inspection?.result === "FAILED").reduce((sum, batch) => sum + batch.quantity, 0);
  const response = await fetch(PLANNING_URL + "/analytics/production-yield", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ produced, accepted, rejected }), signal: AbortSignal.timeout(8000) });
  if (!response.ok) return res.status(502).json({ error: "Production yield analytics failed" });
  res.json(await response.json());
}));
app.get("/openapi.json", (_req, res) => res.json({
  openapi: "3.1.0",
  info: { title: "SupplySphere API", version: "1.0.0", description: "Procurement, warehouse, production, quality and dispatch REST API. Protected routes use a Bearer access token." },
  servers: [{ url: process.env.PUBLIC_API_URL || "http://localhost:4000" }],
  components: { securitySchemes: { bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" } } },
  paths: {
    "/health": { get: { summary: "Liveness", responses: { "200": { description: "API is running" } } } },
    "/ready": { get: { summary: "Database readiness", responses: { "200": { description: "Database is reachable" } } } },
    "/api/auth/login": { post: { summary: "Sign in", responses: { "200": { description: "Access and refresh tokens" }, "401": { description: "Invalid credentials" } } } },
    "/api/auth/refresh": { post: { summary: "Rotate refresh token", responses: { "200": { description: "New token pair" }, "401": { description: "Invalid or expired refresh token" } } } },
    "/api/suppliers": {
      get: { summary: "List suppliers", security: [{ bearerAuth: [] }], responses: { "200": { description: "Supplier list" } } },
      post: { summary: "Create supplier", security: [{ bearerAuth: [] }], responses: { "201": { description: "Supplier created" } } }
    },
    "/api/purchase-orders": {
      get: { summary: "List purchase orders", security: [{ bearerAuth: [] }], responses: { "200": { description: "Purchase order list" } } },
      post: { summary: "Create purchase order", security: [{ bearerAuth: [] }], responses: { "201": { description: "Purchase order created" } } }
    },
    "/api/goods-receipts": { post: { summary: "Post goods receipt and stock movements atomically", security: [{ bearerAuth: [] }], responses: { "201": { description: "Receipt posted" }, "409": { description: "Duplicate or invalid receipt" } } } },
    "/api/inventory/stock": { get: { summary: "Read on-hand, reserved and available stock", security: [{ bearerAuth: [] }], responses: { "200": { description: "Inventory balances" } } } },
    "/api/work-orders/{id}/release": { post: { summary: "Reserve BOM materials and release work order", security: [{ bearerAuth: [] }], responses: { "200": { description: "Work order released" }, "409": { description: "Insufficient stock or conflict" } } } },
    "/api/batches/{id}/inspection": { post: { summary: "Pass or fail a production batch", security: [{ bearerAuth: [] }], responses: { "201": { description: "Inspection saved" } } } },
    "/api/dispatches": {
      get: { summary: "List dispatches", security: [{ bearerAuth: [] }], responses: { "200": { description: "Dispatch list" } } },
      post: { summary: "Create a dispatch from released batches", security: [{ bearerAuth: [] }], responses: { "201": { description: "Dispatch ready" }, "409": { description: "Batch is not quality released" } } }
    },
    "/api/planning/mrp": { post: { summary: "Run explainable material requirements planning", security: [{ bearerAuth: [] }], responses: { "200": { description: "Material requirements" } } } }
  }
}));
app.get("/docs", (_req, res) => res.type("html").send('<!doctype html><html><head><title>SupplySphere API</title><link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css"></head><body><div id="swagger-ui"></div><script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script><script>SwaggerUIBundle({url:"/openapi.json",dom_id:"#swagger-ui"});</script></body></html>'));

app.get("/api/integrations/inventory.csv", requireAuth, allow("ADMIN", "WAREHOUSE", "FINANCE"), asyncRoute(async (_req, res) => {
  const rows = await prisma.item.findMany({ include: { ledger: { include: { warehouse: true } } }, orderBy: { sku: "asc" } });
  const csv = ["sku,item,warehouse,unit,on_hand,reorder_point", ...rows.flatMap((i) => {
    const map = new Map<string, number>();
    i.ledger.forEach((l) => map.set(l.warehouse.name, (map.get(l.warehouse.name) || 0) + l.quantityDelta));
    return [...map].map(([wh, qty]) => [i.sku, i.name, wh, i.unit, qty, i.reorderPoint].map((v) => '"' + String(v).replaceAll('"', '""') + '"').join(","));
  })].join("\n");
  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", "attachment; filename=supplysphere-inventory.csv");
  res.send(csv);
}));
app.post("/api/integrations/items/import", requireAuth, allow("ADMIN", "PROCUREMENT", "WAREHOUSE"), asyncRoute(async (req, res) => {
  const csv = z.string().min(1).max(100000).parse(req.body.csv);
  const lines = csv.trim().split(/\r?\n/); const header = lines.shift()?.split(",").map((x) => x.trim().toLowerCase()) || [];
  const skuIndex = header.indexOf("sku"), nameIndex = header.indexOf("name"), unitIndex = header.indexOf("unit");
  if (skuIndex < 0 || nameIndex < 0) return res.status(400).json({ error: "CSV must contain sku and name columns" });
  const parsed = lines.map((line) => line.split(",").map((v) => v.trim())).filter((cols) => cols[skuIndex] && cols[nameIndex]);
  if (!parsed.length) return res.status(400).json({ error: "CSV has no valid item rows" });
  const result = await prisma.$transaction(async (tx) => {
    let created = 0, skipped = 0;
    for (const cols of parsed) {
      const exists = await tx.item.findUnique({ where: { sku: cols[skuIndex] } });
      if (exists) { skipped++; continue; }
      await tx.item.create({ data: { sku: cols[skuIndex], name: cols[nameIndex], unit: unitIndex >= 0 ? cols[unitIndex] || "pcs" : "pcs" } }); created++;
    }
    return { created, skipped };
  });
  res.status(201).json(result);
}));

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const message = err instanceof Error ? err.message : "Unexpected server error";
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return res.status(409).json({ error: "A record with that unique value already exists" });
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2025") return res.status(404).json({ error: "Record not found" });
  console.error(JSON.stringify({ level: "error", message, time: new Date().toISOString() }));
  res.status(500).json({ error: "The request could not be completed" });
});

if (require.main === module) {
  const server = app.listen(PORT, "0.0.0.0", () => console.log(JSON.stringify({ level: "info", message: "SupplySphere API listening", port: PORT })));
  const shutdown = (signal: string) => {
    console.log(JSON.stringify({ level: "info", message: "Graceful shutdown", signal }));
    server.close(() => { void prisma.$disconnect().finally(() => process.exit(0)); });
    setTimeout(() => process.exit(1), 10000).unref();
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}
export { app };
