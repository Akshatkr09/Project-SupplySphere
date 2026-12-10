# SupplySphere incident runbook

## First response
1. Capture the request ID, actor, affected item/order/batch and approximate time.
2. Check `/ready`, application logs and the relevant audit record before changing data.
3. Prefer a compensating ledger entry over editing or deleting a posted stock movement.
4. Reproduce the failure with synthetic data and add a regression test before closing the incident.

## Stock mismatch
- Compare item + warehouse ledger entries with the inventory screen.
- Check receipt, material issue, production output, adjustment and dispatch references.
- Confirm whether active reservations are being presented separately from on-hand stock.
- Correct with an approved, reasoned stock adjustment; preserve the original movements.

## Duplicate goods receipt
- Search the receipt idempotency key and receipt number.
- The API returns the earlier receipt for a repeated idempotency key and does not post a second ledger movement.
- If two different keys were used for one physical delivery, freeze the purchase order and reconcile supporting documents before a compensating adjustment.

## Failed work order / material reservation
- Check BOM version, planned quantity, available stock and active reservations.
- Release runs inside a serializable transaction; a shortage should return a conflict instead of partially reserving components.
- Retry only after checking stock and reservation state.

## Incorrect BOM
- Compare component quantities with the approved engineering revision.
- Do not silently modify a BOM used by released orders. Create a new version and document affected work orders.

## Supplier delay
- Compare expected PO date to receipt date and contact the supplier through the approved channel.
- Re-plan affected orders using the MRP service; its current baseline is demand-driven and single-level.

## Production queue backlog
- Review draft/released/in-progress work orders, material shortages, batch holds and quality inspection queue.
- Escalate material or quality constraints separately; do not mark a held batch dispatchable.

## Recovery limitations
Database backups and restore drills must be configured in the Neon account and verified by an operator. This runbook does not claim an automatic restore was performed.
