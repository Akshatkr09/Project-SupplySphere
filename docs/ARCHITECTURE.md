# SupplySphere architecture

```mermaid
flowchart LR
  User[Operations user] --> Web[Next.js UI]
  Web --> API[Express REST API]
  API --> DB[(Neon PostgreSQL)]
  API --> Planning[FastAPI planning and analytics]
  API --> Ledger[Inventory ledger and workflow transactions]
  Ledger --> DB
```

- Express owns business records and all state transitions.
- PostgreSQL is authoritative for users, suppliers, purchase orders, receipts, stock movements, BOMs, reservations, batches, inspections, dispatches and audit events.
- FastAPI is stateless. It validates payloads and calculates material requirements, supplier performance, inventory age buckets and yield; it stores no authoritative business data.
- The web client never connects directly to PostgreSQL.
- Goods receipt and work-order release operations use database transactions. Request idempotency is enforced by a unique key on goods receipts. Material reservation uses serializable transaction isolation.
- Important stock movements are append-only ledger records. Corrections use a reasoned adjustment instead of editing historical rows.
