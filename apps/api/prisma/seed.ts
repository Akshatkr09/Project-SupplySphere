import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
const prisma = new PrismaClient();
async function main() {
  const passwordHash = await bcrypt.hash("Supply@123", 10);
  const supplier = await prisma.supplier.upsert({ where: { code: "SUP-ACME" }, update: {}, create: { code: "SUP-ACME", name: "Acme Metals", contactName: "Riya Mehta", email: "orders@acmemetals.example", phone: "+91 98765 43210", leadTimeDays: 5 } });
  await prisma.supplier.upsert({ where: { code: "SUP-PREC" }, update: {}, create: { code: "SUP-PREC", name: "Precision Plastics", contactName: "Arjun Das", email: "supply@precisionplastics.example", phone: "+91 98765 43211", leadTimeDays: 8 } });
  await prisma.supplier.upsert({ where: { code: "SUP-ALLOY" }, update: {}, create: { code: "SUP-ALLOY", name: "Alloy Works", contactName: "Neha Rao", email: "sales@alloyworks.example", phone: "+91 98765 43212", leadTimeDays: 12 } });
  const warehouse = await prisma.warehouse.upsert({ where: { code: "WH-MAIN" }, update: {}, create: { code: "WH-MAIN", name: "Main Warehouse", location: "Plant 01 - Receiving Bay" } });
  const items = [
    ["RM-STEEL", "Stainless steel coil", "kg", 100, false],
    ["RM-POLY", "Engineering polymer pellets", "kg", 80, false],
    ["RM-MOTOR", "Electric motor assembly", "pcs", 20, false],
    ["FG-PUMP", "Industrial pump unit", "pcs", 10, true],
    ["FG-VALVE", "Control valve kit", "pcs", 8, true]
  ] as const;
  const itemMap = new Map<string, string>();
  for (const [sku, name, unit, reorderPoint, isFinishedGood] of items) {
    const row = await prisma.item.upsert({ where: { sku }, update: {}, create: { sku, name, unit, reorderPoint, isFinishedGood } });
    itemMap.set(sku, row.id);
  }
  for (const role of ["ADMIN", "PROCUREMENT", "WAREHOUSE", "PLANNER", "QUALITY", "FINANCE"] as const) {
    const email = role.toLowerCase() + "@supplysphere.demo";
    await prisma.user.upsert({ where: { email }, update: { passwordHash, role }, create: { name: role === "ADMIN" ? "Avery Morgan" : role.charAt(0) + role.slice(1).toLowerCase() + " User", email, passwordHash, role } });
  }
  await prisma.user.upsert({ where: { email: "supplier@supplysphere.demo" }, update: { passwordHash, role: "SUPPLIER", supplierId: supplier.id }, create: { name: "Riya Mehta", email: "supplier@supplysphere.demo", passwordHash, role: "SUPPLIER", supplierId: supplier.id } });
  const po = await prisma.purchaseOrder.upsert({ where: { poNumber: "PO-2026-001" }, update: {}, create: { poNumber: "PO-2026-001", supplierId: supplier.id, status: "APPROVED", expectedAt: new Date(Date.now() + 5 * 86400000), notes: "Initial steel and polymer replenishment", lines: { create: [{ itemId: itemMap.get("RM-STEEL")!, quantity: 500, unitPrice: 240 }, { itemId: itemMap.get("RM-POLY")!, quantity: 300, unitPrice: 180 }] } } });
  const receipt = await prisma.goodsReceipt.upsert({ where: { idempotencyKey: "seed-receipt-2026-001" }, update: {}, create: { receiptNumber: "GRN-2026-001", purchaseOrderId: po.id, warehouseId: warehouse.id, idempotencyKey: "seed-receipt-2026-001", lines: { create: [{ itemId: itemMap.get("RM-STEEL")!, quantity: 260, unitCost: 240 }, { itemId: itemMap.get("RM-POLY")!, quantity: 150, unitCost: 180 }] } } });
  for (const [sku, quantity] of [["RM-STEEL", 260], ["RM-POLY", 150]] as const) {
    const ref = "SEED-" + sku;
    if (!(await prisma.stockLedger.findFirst({ where: { reference: ref } }))) await prisma.stockLedger.create({ data: { itemId: itemMap.get(sku)!, warehouseId: warehouse.id, type: "RECEIPT", quantityDelta: quantity, reference: ref, note: "Demonstration opening stock" } });
  }
  await prisma.purchaseOrder.update({ where: { id: po.id }, data: { status: "PART_RECEIVED" } });
  const bom = await prisma.bom.upsert({ where: { code: "BOM-PUMP-V1" }, update: {}, create: { code: "BOM-PUMP-V1", productItemId: itemMap.get("FG-PUMP")!, version: 1, lines: { create: [{ itemId: itemMap.get("RM-STEEL")!, quantityPerUnit: 4 }, { itemId: itemMap.get("RM-POLY")!, quantityPerUnit: 2 }, { itemId: itemMap.get("RM-MOTOR")!, quantityPerUnit: 1 }] } } });
  if (!(await prisma.stockLedger.findFirst({ where: { reference: "SEED-MOTOR" } }))) await prisma.stockLedger.create({ data: { itemId: itemMap.get("RM-MOTOR")!, warehouseId: warehouse.id, type: "RECEIPT", quantityDelta: 50, reference: "SEED-MOTOR", note: "Demonstration opening stock" } });
  await prisma.workOrder.upsert({ where: { workOrderNumber: "WO-2026-001" }, update: {}, create: { workOrderNumber: "WO-2026-001", bomId: bom.id, plannedQuantity: 20 } });
  await prisma.$transaction(async (tx) => {
    await tx.auditLog.createMany({ data: [{ userId: (await tx.user.findUniqueOrThrow({ where: { email: "admin@supplysphere.demo" } })).id, action: "SEED", entity: "SupplySphere", entityId: "demo", details: { message: "Demo environment initialized" } }] , skipDuplicates: true });
  });
  console.log("SupplySphere demo data ready", { receipt: receipt.receiptNumber });
}
main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
