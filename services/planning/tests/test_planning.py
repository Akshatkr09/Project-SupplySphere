from fastapi.testclient import TestClient
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from main import app

client = TestClient(app)

def test_mrp_explodes_bom_and_reports_shortage():
    response = client.post("/mrp/calculate", json={
        "demand": [{"itemId": "fg1", "quantity": 10}],
        "safety_stock": 2,
        "items": [{"id": "rm1", "sku": "RM-1", "name": "Steel", "on_hand": 15, "reorder_point": 10}],
        "boms": [{"product_item_id": "fg1", "components": [{"item_id": "rm1", "quantity_per_unit": 2}]}]
    })
    assert response.status_code == 200
    row = response.json()["requirements"][0]
    assert row["gross_requirement"] == 20
    assert row["net_requirement"] == 7
    assert row["shortage"] is True

def test_mrp_reports_missing_bom():
    response = client.post("/mrp/calculate", json={"demand": [{"itemId": "unknown", "quantity": 2}], "items": [], "boms": []})
    assert response.json()["missing_boms"] == ["unknown"]

def test_supplier_performance():
    response = client.post("/analytics/supplier-performance", json={"suppliers": [{
        "name": "A", "lead_time_days": 5,
        "orders": [{"expected_at": "2026-12-01T00:00:00", "received_at": "2026-12-01T12:00:00"},
                   {"expected_at": "2026-12-01T00:00:00", "received_at": "2026-12-03T12:00:00"}]
    }]})
    assert response.json()["suppliers"][0]["on_time_rate"] == 50.0

def test_yield_rejects_invalid_balance():
    response = client.post("/analytics/production-yield", json={"produced": 10, "accepted": 8, "rejected": 4})
    assert response.json()["error"]
