from datetime import date, datetime
from typing import Optional
from fastapi import FastAPI
from pydantic import BaseModel, Field, ConfigDict

app = FastAPI(title="SupplySphere Planning & Analytics", version="1.0.0",
              description="Stateless MRP calculations and operating analytics. PostgreSQL remains the system of record.")

class DemandLine(BaseModel):
    itemId: str
    quantity: float = Field(gt=0)
    dueDate: Optional[str] = None

class ItemInput(BaseModel):
    id: str
    sku: str
    name: str
    is_finished_good: bool = False
    on_hand: float = 0
    reorder_point: float = 0

class ComponentInput(BaseModel):
    item_id: str
    quantity_per_unit: float = Field(gt=0)

class BomInput(BaseModel):
    product_item_id: str
    components: list[ComponentInput]

class MrpRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True)
    demand: list[DemandLine] = Field(min_length=1)
    safety_stock: float = Field(default=0, ge=0)
    items: list[ItemInput] = []
    boms: list[BomInput] = []

@app.get("/health")
def health():
    return {"status": "ok", "service": "supplysphere-planning"}

@app.post("/mrp/calculate")
def calculate_mrp(payload: MrpRequest):
    """Single-level BOM explosion. Demand quantities are explicit inputs.
    Assumptions: on-hand is ledger balance supplied by the core API; safety
    stock is a flat quantity added to each component's gross requirement.
    """
    item_by_id = {item.id: item for item in payload.items}
    bom_by_product = {bom.product_item_id: bom for bom in payload.boms}
    gross: dict[str, float] = {}
    drivers: dict[str, list[str]] = {}
    missing_boms: list[str] = []
    for demand in payload.demand:
        bom = bom_by_product.get(demand.itemId)
        if not bom:
            missing_boms.append(demand.itemId)
            continue
        for component in bom.components:
            gross[component.item_id] = gross.get(component.item_id, 0) + demand.quantity * component.quantity_per_unit
            drivers.setdefault(component.item_id, []).append(demand.itemId)
    rows = []
    for item_id, required in gross.items():
        item = item_by_id.get(item_id)
        if not item:
            continue
        net = max(0.0, required + payload.safety_stock - item.on_hand)
        suggested = max(net, max(0.0, item.reorder_point - item.on_hand))
        rows.append({
            "item_id": item_id, "sku": item.sku, "item": item.name,
            "gross_requirement": round(required, 2), "on_hand": round(item.on_hand, 2),
            "safety_stock": round(payload.safety_stock, 2),
            "net_requirement": round(net, 2), "reorder_point": item.reorder_point,
            "suggested_purchase_quantity": round(suggested, 2),
            "shortage": net > 0, "driven_by": drivers.get(item_id, [])
        })
    rows.sort(key=lambda row: (not row["shortage"], row["sku"]))
    return {
        "method": "single-level BOM explosion",
        "assumptions": [
            "Demand is supplied by the planner; no statistical forecast is inferred.",
            "On-hand balances are computed by the core API from the stock ledger.",
            "Active reservations are not deducted in this baseline calculation.",
            "Safety stock is a flat quantity applied to each required component."
        ],
        "requirements": rows,
        "missing_boms": missing_boms,
        "shortage_count": sum(1 for row in rows if row["shortage"])
    }

class SupplierOrder(BaseModel):
    expected_at: datetime
    received_at: Optional[datetime] = None

class SupplierInput(BaseModel):
    name: str
    lead_time_days: int = Field(ge=0)
    orders: list[SupplierOrder] = []

class SupplierPerformanceRequest(BaseModel):
    suppliers: list[SupplierInput] = []

@app.post("/analytics/supplier-performance")
def supplier_performance(payload: SupplierPerformanceRequest):
    result = []
    for supplier in payload.suppliers:
        completed = [o for o in supplier.orders if o.received_at]
        on_time = sum(1 for o in completed if o.received_at.date() <= o.expected_at.date())
        result.append({
            "supplier": supplier.name, "orders": len(supplier.orders),
            "received": len(completed), "on_time": on_time,
            "on_time_rate": round(on_time / len(completed) * 100, 1) if completed else None,
            "open_orders": len(supplier.orders) - len(completed),
            "basis": "receipt date compared with purchase order expected date"
        })
    return {"suppliers": result}

class InventoryLot(BaseModel):
    item: str
    sku: str
    quantity: float = Field(ge=0)
    received_at: date

class InventoryAgingRequest(BaseModel):
    lots: list[InventoryLot] = []
    as_of: date = Field(default_factory=date.today)

@app.post("/analytics/inventory-aging")
def inventory_aging(payload: InventoryAgingRequest):
    buckets = {"0-30 days": 0.0, "31-60 days": 0.0, "61-90 days": 0.0, "90+ days": 0.0}
    details = []
    for lot in payload.lots:
        age = max(0, (payload.as_of - lot.received_at).days)
        key = "0-30 days" if age <= 30 else "31-60 days" if age <= 60 else "61-90 days" if age <= 90 else "90+ days"
        buckets[key] += lot.quantity
        details.append({"sku": lot.sku, "item": lot.item, "quantity": lot.quantity, "age_days": age, "bucket": key})
    return {"as_of": payload.as_of.isoformat(), "quantity_by_age": buckets, "lots": details}

class YieldInput(BaseModel):
    produced: float = Field(ge=0)
    accepted: float = Field(ge=0)
    rejected: float = Field(ge=0)

@app.post("/analytics/production-yield")
def production_yield(payload: YieldInput):
    if payload.accepted + payload.rejected > payload.produced:
        return {"error": "Accepted plus rejected quantity cannot exceed produced quantity"}
    return {
        "produced": payload.produced, "accepted": payload.accepted, "rejected": payload.rejected,
        "yield_rate": round(payload.accepted / payload.produced * 100, 1) if payload.produced else 0,
        "rejection_rate": round(payload.rejected / payload.produced * 100, 1) if payload.produced else 0
    }
