"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";

const API = process.env.NEXT_PUBLIC_API_URL || (process.env.NODE_ENV === "development" ? "http://localhost:4000" : "");
const NAV = [
  ["overview", "Overview", "⌂"], ["suppliers", "Suppliers", "◈"], ["purchasing", "Purchasing", "⇢"],
  ["inventory", "Inventory", "▦"], ["production", "Production", "⚙"], ["quality", "Quality", "✓"],
  ["dispatch", "Dispatch", "↗"], ["planning", "Planning & insights", "⌁"], ["audit", "Audit trail", "≡"]
];
const roleNav: Record<string, string[]> = {
  ADMIN: NAV.map((x) => x[0]),
  PROCUREMENT: ["overview", "suppliers", "purchasing", "inventory", "planning"],
  SUPPLIER: ["overview", "purchasing"],
  WAREHOUSE: ["overview", "purchasing", "inventory", "production", "dispatch"],
  PLANNER: ["overview", "inventory", "production", "planning"],
  QUALITY: ["overview", "quality", "production"],
  FINANCE: ["overview", "suppliers", "purchasing", "inventory", "dispatch", "audit"]
};
type User = { id: string; name: string; email: string; role: string; supplierId?: string | null };
type Row = Record<string, any>;

async function request(path: string, token: string, options: RequestInit = {}) {
  const response = await fetch(API + path, {
    ...options,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}), ...(options.headers || {}) },
    cache: "no-store"
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.error || "Request failed (" + response.status + ")");
  }
  const type = response.headers.get("content-type") || "";
  return type.includes("application/json") ? response.json() : response.text();
}

function pretty(value: unknown) {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "object") return Array.isArray(value) ? value.length + " records" : JSON.stringify(value);
  return String(value);
}
function statusClass(status: unknown) {
  const value = String(status || "").toLowerCase();
  return value.includes("fail") || value.includes("hold") || value.includes("cancel") ? "status bad" :
    value.includes("ready") || value.includes("passed") || value.includes("received") || value.includes("released") || value.includes("dispatched") ? "status good" : "status neutral";
}
function Table({ rows, columns, onAction }: { rows: Row[]; columns: string[]; onAction?: (row: Row, action: string) => void }) {
  if (!rows?.length) return <div className="empty"><span className="empty-icon">▤</span><b>Nothing here yet</b><span>New records will appear here as your team works.</span></div>;
  return <div className="table-wrap"><table><thead><tr>{columns.map((c) => <th key={c}>{c.replace(/([A-Z])/g, " $1")}</th>)}{onAction && <th>Action</th>}</tr></thead><tbody>
    {rows.map((row, i) => <tr key={row.id || row.sku || row.poNumber || row.batchNumber || i}>{columns.map((c) => <td key={c}>{c.toLowerCase().includes("status") ? <span className={statusClass(row[c])}>{pretty(row[c])}</span> : pretty(row[c])}</td>)}{onAction && <td><button className="text-button" onClick={() => onAction(row, "open")}>Open ↗</button></td>}</tr>)}
  </tbody></table></div>;
}
function Field({ label, name, type = "text", required = true, defaultValue, options, placeholder }: any) {
  return <label className="field"><span>{label}</span>{options ?
    <select name={name} required={required} defaultValue={defaultValue || ""}><option value="" disabled>Select {label.toLowerCase()}</option>{options.map((o: any) => <option key={o.value} value={o.value}>{o.label}</option>)}</select> :
    <input name={name} type={type} required={required} defaultValue={defaultValue} placeholder={placeholder} step={type === "number" ? "any" : undefined}/>}</label>;
}
function Panel({ title, subtitle, children, action }: any) {
  return <section className="panel"><div className="panel-head"><div><h3>{title}</h3>{subtitle && <p>{subtitle}</p>}</div>{action}</div>{children}</section>;
}

export default function Home() {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState("");
  const [refresh, setRefresh] = useState("");
  const [tab, setTab] = useState("overview");
  const [data, setData] = useState<Record<string, any>>({});
  const [summary, setSummary] = useState<any>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loginEmail, setLoginEmail] = useState("admin@supplysphere.demo");
  const [loginPassword, setLoginPassword] = useState("Supply@123");
  const [mrpResult, setMrpResult] = useState<any>(null);
  const [mrpItem, setMrpItem] = useState("");
  const [mrpQty, setMrpQty] = useState("25");
  const [lookup, setLookup] = useState("");
  const [lookupResult, setLookupResult] = useState<any>(null);
  const [actionTarget, setActionTarget] = useState<Row | null>(null);

  const load = useCallback(async (activeToken: string) => {
    const endpoints: Record<string, string> = {
      suppliers: "/api/suppliers", purchaseOrders: "/api/purchase-orders", warehouses: "/api/warehouses",
      items: "/api/items", stock: "/api/inventory/stock", ledger: "/api/inventory/ledger",
      boms: "/api/boms", workOrders: "/api/work-orders", batches: "/api/batches",
      dispatches: "/api/dispatches", audit: "/api/audit-logs"
    };
    const pairs = await Promise.all(Object.entries(endpoints).map(async ([key, path]) => {
      try { return [key, await request(path, activeToken)] as const; } catch { return [key, []] as const; }
    }));
    setData(Object.fromEntries(pairs));
    try { setSummary(await request("/api/dashboard/summary", activeToken)); } catch {}
  }, []);

  useEffect(() => {
    const saved = localStorage.getItem("ss_access");
    const savedRefresh = localStorage.getItem("ss_refresh") || "";
    if (saved) {
      setToken(saved); setRefresh(savedRefresh);
      request("/api/auth/me", saved).then((r) => { setUser(r.user); load(saved); }).catch(() => {
        if (savedRefresh) request("/api/auth/refresh", "", { method: "POST", body: JSON.stringify({ refreshToken: savedRefresh }) })
          .then((r) => { localStorage.setItem("ss_access", r.accessToken); localStorage.setItem("ss_refresh", r.refreshToken); setToken(r.accessToken); setRefresh(r.refreshToken); setUser(r.user); load(r.accessToken); })
          .catch(() => { localStorage.removeItem("ss_access"); localStorage.removeItem("ss_refresh"); });
      });
    }
  }, [load]);

  const visibleNav = useMemo(() => NAV.filter((x) => !user || (roleNav[user.role] || roleNav.ADMIN).includes(x[0])), [user]);
  const notify = (text: string) => { setMessage(text); setError(""); window.setTimeout(() => setMessage(""), 4500); };
  const fail = (text: string) => { setError(text); setMessage(""); };
  const login = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); fail("");
    try {
      const result = await request("/api/auth/login", "", { method: "POST", body: JSON.stringify({ email: loginEmail, password: loginPassword }) });
      localStorage.setItem("ss_access", result.accessToken); localStorage.setItem("ss_refresh", result.refreshToken);
      setToken(result.accessToken); setRefresh(result.refreshToken); setUser(result.user); setTab("overview"); await load(result.accessToken);
    } catch (e: any) { fail(e.message); } finally { setBusy(false); }
  };
  const logout = async () => {
    try { await request("/api/auth/logout", token, { method: "POST", body: JSON.stringify({ refreshToken: refresh }) }); } catch {}
    localStorage.removeItem("ss_access"); localStorage.removeItem("ss_refresh");
    setToken(""); setRefresh(""); setUser(null); setData({}); setSummary({}); setTab("overview");
  };
  const submit = async (e: FormEvent, path: string, transform?: (v: Record<string, FormDataEntryValue>) => unknown) => {
    e.preventDefault(); const form = e.currentTarget as HTMLFormElement; const raw = Object.fromEntries(new FormData(form).entries());
    setBusy(true); fail("");
    try {
      const payload = transform ? transform(raw) : raw;
      await request(path, token, { method: "POST", body: JSON.stringify(payload) });
      form.reset(); setActionTarget(null); await load(token); notify("Saved successfully. The latest records are now visible.");
    } catch (e: any) { fail(e.message); } finally { setBusy(false); }
  };
  const action = async (path: string, method = "POST", payload: any = {}) => {
    setBusy(true); fail("");
    try { await request(path, token, { method, body: JSON.stringify(payload) }); await load(token); notify("Workflow updated successfully."); }
    catch (e: any) { fail(e.message); } finally { setBusy(false); }
  };
  const runMrp = async (e: FormEvent) => {
    e.preventDefault(); const form=e.currentTarget as HTMLFormElement;
    const productId=String(new FormData(form).get("product") || "");
    setMrpItem(productId); setBusy(true); fail("");
    try { const r = await request("/api/planning/mrp", token, { method: "POST", body: JSON.stringify({ demand: [{ itemId: productId, quantity: Number(mrpQty) }], safetyStock: 5 }) }); setMrpResult(r); }
    catch (e: any) { fail(e.message); } finally { setBusy(false); }
  };
  const lookupItem = async (e: FormEvent) => {
    e.preventDefault(); try { setLookupResult(await request("/api/items/lookup/" + encodeURIComponent(lookup), token)); } catch (e: any) { fail(e.message); setLookupResult(null); }
  };

  if (!user) return <main className="login-shell">
    <div className="login-aside"><div className="brand large"><span className="brand-mark">S</span><span>Supply<span>Sphere</span></span></div><div className="login-copy"><div className="eyebrow">MANUFACTURING OPERATIONS PLATFORM</div><h1>Keep materials moving.<br/><em>Keep production in sync.</em></h1><p>One connected workspace for procurement, inventory, production planning and quality.</p><div className="login-points"><span>✓ Connected operations</span><span>✓ Traceable inventory</span><span>✓ Production visibility</span></div></div><div className="login-foot">SUPPLYSPHERE · OPERATIONS SUITE</div></div>
    <div className="login-main"><form className="login-card" onSubmit={login}><div className="login-icon">↗</div><div className="eyebrow">WELCOME BACK</div><h2>Sign in to your workspace</h2><p className="muted">Use your work account to continue.</p>
      <label className="field"><span>Email address</span><input type="email" value={loginEmail} onChange={(e) => setLoginEmail(e.target.value)} required autoComplete="username"/></label>
      <label className="field"><span>Password</span><input type="password" value={loginPassword} onChange={(e) => setLoginPassword(e.target.value)} required autoComplete="current-password"/></label>
      {error && <div className="alert error">{error}</div>}<button className="primary wide" disabled={busy}>{busy ? "Signing in..." : "Sign in to SupplySphere"} <span>→</span></button>
      <div className="demo-login"><b>Demo workspace</b><span>Admin account is prefilled. You can switch roles after signing in.</span><small>Shared demo password: <code>Supply@123</code></small></div>
      <div className="role-chips">{["admin","procurement","warehouse","planner","quality","finance","supplier"].map((r) => <button type="button" key={r} onClick={() => setLoginEmail(r + "@supplysphere.demo")}>{r}</button>)}</div>
    </form><div className="login-legal">Secure role-based access · Demo environment uses synthetic records</div></div>
  </main>;

  const title = NAV.find((x) => x[0] === tab)?.[1] || "Overview";
  const suppliers = data.suppliers || [], items = data.items || [], warehouses = data.warehouses || [];
  const selectedWarehouses = warehouses.map((w: Row) => ({ value: w.id, label: w.code + " · " + w.name }));
  const selectedSuppliers = suppliers.map((s: Row) => ({ value: s.id, label: s.name }));
  const selectedItems = items.map((i: Row) => ({ value: i.id, label: i.sku + " · " + i.name }));
  const boms = data.boms || [], workOrders = data.workOrders || [], batches = data.batches || [];

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><span className="brand-mark">S</span><span>Supply<span>Sphere</span></span></div>
      <div className="workspace"><span className="workspace-dot"></span><div><b>Orion Manufacturing</b><small>Operations workspace</small></div><span className="chevron">⌄</span></div>
      <div className="nav-label">WORKSPACE</div>
      <nav>{visibleNav.map(([id, label, icon]) => <button key={id} className={tab === id ? "nav-item active" : "nav-item"} onClick={() => setTab(id)}><span className="nav-icon">{icon}</span>{label}{tab === id && <span className="nav-active"/>}</button>)}</nav>
      <div className="sidebar-bottom"><div className="help-card"><span className="help-icon">?</span><b>Need a hand?</b><small>Check the quick-start guide for common workflows.</small><a href="https://github.com/Akshatkr09/Project-SupplySphere" target="_blank" rel="noreferrer">Project documentation ↗</a></div><div className="user-mini"><div className="avatar">{user.name.slice(0,1)}</div><div className="user-meta"><b>{user.name}</b><small>{user.role.toLowerCase()}</small></div><button title="Sign out" onClick={logout} className="logout-icon">⇥</button></div></div>
    </aside>
    <main className="main-area">
      <header className="topbar"><div><div className="breadcrumb">Operations <span>/</span> {title}</div><h1>{title}</h1></div><div className="top-actions"><div className="system-status"><span></span> All systems operational</div><button className="icon-button" onClick={() => load(token)} title="Refresh data">↻</button><div className="top-user"><div className="avatar small">{user.name.slice(0,1)}</div><div><b>{user.name}</b><small>{user.role.toLowerCase()}</small></div></div><button className="logout-button" onClick={logout}>Sign out</button></div></header>
      {message && <div className="toast success">{message}</div>}{error && <div className="toast error">{error}<button onClick={() => setError("")}>×</button></div>}
      {tab === "overview" && <div className="content">
        <div className="welcome-row"><div><div className="eyebrow">THURSDAY · OPERATIONS SNAPSHOT</div><h2>Good to see you, {user.name.split(" ")[0]}.</h2><p>Here&apos;s what&apos;s moving across your supply chain today.</p></div><div className="date-pill">● LIVE WORKSPACE</div></div>
        <div className="stat-grid">
          {[["Active suppliers", summary.suppliers ?? "—", "Approved supply partners", "◈"],["Open purchase orders", summary.openOrders ?? "—", "Awaiting completion", "⇢"],["Low-stock items", summary.lowStock ?? "—", "At or below reorder point", "▦"],["Open work orders", summary.openWorkOrders ?? "—", "Production in progress", "⚙"],["Quality holds", summary.heldBatches ?? "—", "Awaiting inspection/release", "✓"],["Ready to dispatch", summary.readyDispatches ?? "—", "Completed and quality-cleared", "↗"]].map((s) => <div className="stat-card" key={s[0]}><div className="stat-top"><span>{s[0]}</span><i>{s[3]}</i></div><strong>{s[1]}</strong><small>{s[2]}</small></div>)}
        </div>
        <div className="overview-grid"><Panel title="Inventory alerts" subtitle="Items that need a replenishment review"><Table rows={(summary.lowStockItems || []).map((x: Row) => ({ ...x, available: x.onHand }))} columns={["sku","name","available","reorderPoint"]}/></Panel><Panel title="Quick actions" subtitle="Jump into a common operations task"><div className="quick-actions">{[["Create purchase order","purchasing","＋"],["Receive materials","purchasing","⇣"],["Release work order","production","⚙"],["Inspect production batch","quality","✓"],["Prepare dispatch","dispatch","↗"],["Run material plan","planning","⌁"]].map((x) => <button key={x[0]} onClick={() => setTab(x[1])}><i>{x[2]}</i><span>{x[0]}</span><b>→</b></button>)}</div></Panel></div>
      </div>}

      {tab === "suppliers" && <div className="content two-col">
        <Panel title="Supplier directory" subtitle="Manage approved vendors and lead times"><Table rows={suppliers} columns={["code","name","contactName","email","leadTimeDays","active"]}/></Panel>
        <Panel title="Add supplier" subtitle="Create a supplier record">
          <form className="form-grid" onSubmit={(e) => submit(e, "/api/suppliers", (v) => ({ ...v, leadTimeDays: Number(v.leadTimeDays) }))}>
            <Field label="Supplier code" name="code" placeholder="SUP-NEW"/><Field label="Supplier name" name="name"/><Field label="Contact person" name="contactName"/><Field label="Email" name="email" type="email"/><Field label="Phone" name="phone"/><Field label="Lead time (days)" name="leadTimeDays" type="number" defaultValue="7"/><button className="primary" disabled={busy}>Add supplier →</button>
          </form>
          {user.role === "PROCUREMENT" && <p className="form-note">Supplier updates are recorded in the audit trail.</p>}
        </Panel>
      </div>}

      {tab === "purchasing" && <div className="content stack">
        <Panel title={user.role === "SUPPLIER" ? "My purchase orders" : "Purchase orders"} subtitle="Monitor purchasing commitments and receiving status"><Table rows={(data.purchaseOrders || []).map((p: Row) => ({...p, supplierName:p.supplier?.name || "—"}))} columns={["poNumber","supplierName","status","expectedAt","notes"]}/></Panel>
        {user.role !== "SUPPLIER" && <div className="two-col"><Panel title="Create purchase order" subtitle="Raise a supplier order for one line item">
          <form className="form-grid" onSubmit={(e) => submit(e, "/api/purchase-orders", (v) => ({ poNumber:v.poNumber, supplierId:v.supplierId, expectedAt:new Date(v.expectedAt).toISOString(), notes:v.notes, lines:[{itemId:v.itemId, quantity:Number(v.quantity), unitPrice:Number(v.unitPrice)}] }))}>
            <Field label="PO number" name="poNumber" placeholder="PO-2026-002"/><Field label="Supplier" name="supplierId" options={selectedSuppliers}/><Field label="Expected date" name="expectedAt" type="date"/><Field label="Item" name="itemId" options={selectedItems}/><Field label="Quantity" name="quantity" type="number"/><Field label="Unit price" name="unitPrice" type="number"/><Field label="Notes" name="notes" required={false}/><button className="primary" disabled={busy}>Create purchase order →</button>
          </form>
        </Panel><Panel title="Receive incoming goods" subtitle="Post a receipt against a submitted or approved PO">
          <form className="form-grid" onSubmit={(e) => submit(e, "/api/goods-receipts", (v) => ({ receiptNumber:v.receiptNumber, purchaseOrderId:v.purchaseOrderId, warehouseId:v.warehouseId, idempotencyKey:v.idempotencyKey || crypto.randomUUID(), lines:[{itemId:v.itemId, quantity:Number(v.quantity), unitCost:Number(v.unitCost)}] }))}>
            <Field label="Receipt / GRN number" name="receiptNumber" placeholder="GRN-2026-002"/><Field label="Purchase order" name="purchaseOrderId" options={(data.purchaseOrders || []).map((p: Row) => ({value:p.id,label:p.poNumber + " · " + p.status}))}/><Field label="Receiving warehouse" name="warehouseId" options={selectedWarehouses}/><Field label="Item" name="itemId" options={selectedItems}/><Field label="Received quantity" name="quantity" type="number"/><Field label="Unit cost" name="unitCost" type="number"/><Field label="Idempotency key (optional)" name="idempotencyKey" required={false} placeholder="Auto-generated when blank"/><button className="primary" disabled={busy}>Post goods receipt →</button>
          </form><p className="form-note">The receipt and stock-ledger entries post together. Repeated keys do not post stock twice.</p>
        </Panel></div>}
        {user.role !== "SUPPLIER" && <Panel title="Purchase order actions" subtitle="Approve or submit draft orders"><div className="action-list">{(data.purchaseOrders || []).map((po: Row) => <div className="action-row" key={po.id}><div><b>{po.poNumber}</b><small>{po.supplier?.name || "Supplier"} · {po.status}</small></div><button className="secondary small-btn" onClick={() => action("/api/purchase-orders/" + po.id + "/status", "PATCH", {status: po.status === "DRAFT" ? "SUBMITTED" : "APPROVED"})} disabled={busy}>{po.status === "DRAFT" ? "Submit" : po.status === "SUBMITTED" ? "Approve" : "Update status"}</button></div>)}</div></Panel>}
      </div>}

      {tab === "inventory" && <div className="content stack">
        <Panel title="Stock by warehouse" subtitle="On-hand, reserved and available quantities"><div className="panel-tools"><button className="secondary link-button" onClick={async () => { try { const r=await fetch(API+"/api/integrations/inventory.csv",{headers:{Authorization:"Bearer "+token}}); if(!r.ok) throw new Error("Could not export inventory"); const blob=await r.blob(); const url=URL.createObjectURL(blob); const a=document.createElement("a"); a.href=url; a.download="supplysphere-inventory.csv"; a.click(); URL.revokeObjectURL(url); } catch(e:any) { fail(e.message); } }}>Export CSV ↗</button></div><Table rows={data.stock || []} columns={["sku","item","warehouse","onHand","reserved","available","reorderPoint","lowStock"]}/></Panel>
        <div className="two-col"><Panel title="Add inventory item" subtitle="Register a raw material or finished good"><form className="form-grid" onSubmit={(e) => submit(e, "/api/items", (v) => ({...v,reorderPoint:Number(v.reorderPoint),isFinishedGood:v.isFinishedGood === "true"}))}>
          <Field label="SKU" name="sku" placeholder="RM-COPPER"/><Field label="Item name" name="name"/><Field label="Unit" name="unit" defaultValue="pcs"/><Field label="Reorder point" name="reorderPoint" type="number" defaultValue="0"/><Field label="Item type" name="isFinishedGood" options={[{value:"false",label:"Raw material / component"},{value:"true",label:"Finished good"}]}/><button className="primary" disabled={busy}>Add item →</button>
        </form></Panel><Panel title="Stock adjustment" subtitle="Correct a count with a reason and audit record"><form className="form-grid" onSubmit={(e) => submit(e, "/api/inventory/adjustments", (v) => ({itemId:v.itemId,warehouseId:v.warehouseId,quantityDelta:Number(v.quantityDelta),reason:v.reason}))}>
          <Field label="Item" name="itemId" options={selectedItems}/><Field label="Warehouse" name="warehouseId" options={selectedWarehouses}/><Field label="Quantity change (+/-)" name="quantityDelta" type="number"/><Field label="Reason" name="reason"/><button className="primary" disabled={busy}>Post adjustment →</button>
        </form></Panel></div>
        <div className="two-col"><Panel title="Warehouse directory" subtitle="Active storage locations"><Table rows={warehouses} columns={["code","name","location"]}/></Panel><Panel title="Add warehouse" subtitle="Register a receiving or storage site"><form className="form-grid" onSubmit={(e) => submit(e, "/api/warehouses")}><Field label="Warehouse code" name="code"/><Field label="Warehouse name" name="name"/><Field label="Location" name="location"/><button className="primary" disabled={busy}>Add warehouse →</button></form></Panel></div>
        <Panel title="Barcode / QR lookup" subtitle="Type an SKU or use a USB / keyboard barcode scanner"><form className="inline-form" onSubmit={lookupItem}><input value={lookup} onChange={(e) => setLookup(e.target.value)} placeholder="Scan or enter an SKU (e.g. RM-STEEL)"/><button className="secondary">Find item</button></form>{lookupResult && <div className="lookup-result"><b>{lookupResult.sku} · {lookupResult.name}</b><span>{lookupResult.unit} · Reorder point {lookupResult.reorderPoint}</span></div>}</Panel>
        <Panel title="Import item master" subtitle="CSV columns: sku,name,unit. Existing SKUs are skipped."><form className="form-grid" onSubmit={(e) => submit(e, "/api/integrations/items/import", (v) => ({csv:v.csv}))}><Field label="CSV data" name="csv" required={true} placeholder={'sku,name,unit\nRM-COPPER,Copper wire,kg'}/><button className="primary" disabled={busy}>Validate and import →</button></form></Panel>
      </div>}

      {tab === "production" && <div className="content stack">
        <Panel title="Production work orders" subtitle="BOM-driven manufacturing schedule"><Table rows={workOrders.map((w: Row) => ({...w, bom: w.bom?.code, product: w.bom?.productItem?.name, reservations: w.reservations?.length}))} columns={["workOrderNumber","bom","product","plannedQuantity","completedQuantity","status","reservations"]}/></Panel>
        <div className="two-col"><Panel title="Create work order" subtitle="Plan a production quantity against an active BOM"><form className="form-grid" onSubmit={(e) => submit(e, "/api/work-orders", (v) => ({workOrderNumber:v.workOrderNumber,bomId:v.bomId,plannedQuantity:Number(v.plannedQuantity)}))}><Field label="Work order no." name="workOrderNumber" placeholder="WO-2026-002"/><Field label="Bill of materials" name="bomId" options={boms.map((b: Row) => ({value:b.id,label:b.code+" · "+b.productItem?.name}))}/><Field label="Planned quantity" name="plannedQuantity" type="number"/><button className="primary" disabled={busy}>Create work order →</button></form></Panel>
        <Panel title="Create bill of materials" subtitle="Define a product and one component requirement"><form className="form-grid" onSubmit={(e) => submit(e, "/api/boms", (v) => ({code:v.code,productItemId:v.productItemId,version:Number(v.version),lines:[{itemId:v.itemId,quantityPerUnit:Number(v.quantityPerUnit)}]}))}><Field label="BOM code" name="code" placeholder="BOM-PUMP-V2"/><Field label="Finished product" name="productItemId" options={selectedItems}/><Field label="Version" name="version" type="number" defaultValue="1"/><Field label="Component item" name="itemId" options={selectedItems}/><Field label="Quantity per unit" name="quantityPerUnit" type="number"/><button className="primary" disabled={busy}>Save BOM →</button></form></Panel></div>
        <Panel title="Work order controls" subtitle="Release material, issue to production and record output"><div className="workflow-list">{workOrders.map((w: Row) => <div className="workflow-row" key={w.id}><div><b>{w.workOrderNumber}</b><small>{w.bom?.productItem?.name} · {w.plannedQuantity} planned · {w.status}</small></div><div className="button-row">{w.status === "DRAFT" && <button className="secondary small-btn" onClick={() => action("/api/work-orders/"+w.id+"/release")}>Reserve & release</button>}{["RELEASED","IN_PROGRESS"].includes(w.status) && <button className="secondary small-btn" onClick={() => { const id=warehouses[0]?.id; if(id) action("/api/work-orders/"+w.id+"/consume","POST",{warehouseId:id}); else fail("Create a warehouse first."); }}>Issue reserved materials</button>}{["RELEASED","IN_PROGRESS"].includes(w.status) && <button className="primary small-btn" onClick={() => setActionTarget({...w,action:"complete"})}>Record output</button>}</div></div>)}</div>
          {actionTarget?.action === "complete" && <form className="inline-form action-form" onSubmit={(e) => {e.preventDefault(); const f=new FormData(e.currentTarget as HTMLFormElement); action("/api/work-orders/"+actionTarget.id+"/complete","POST",{quantity:Number(f.get("quantity")),batchNumber:f.get("batchNumber")}); setActionTarget(null);}}><b>Output for {actionTarget.workOrderNumber}</b><input name="batchNumber" placeholder="Batch number" required/><input name="quantity" type="number" step="any" placeholder="Good output qty" required/><button className="primary">Record batch</button><button type="button" className="text-button" onClick={() => setActionTarget(null)}>Cancel</button></form>}
        </Panel>
        <Panel title="Active BOMs" subtitle="Component quantity per finished unit"><Table rows={boms.flatMap((b: Row) => (b.lines || []).map((l: Row) => ({code:b.code,product:b.productItem?.sku,component:l.item?.sku,componentName:l.item?.name,quantityPerUnit:l.quantityPerUnit}))) } columns={["code","product","component","componentName","quantityPerUnit"]}/></Panel>
      </div>}

      {tab === "quality" && <div className="content stack"><Panel title="Production batches" subtitle="Quality holds prevent unapproved finished goods from dispatch"><Table rows={batches.map((b: Row) => ({...b,item:b.item?.name,workOrder:b.workOrder?.workOrderNumber,inspection:b.inspection?.result}))} columns={["batchNumber","item","workOrder","quantity","status","inspection"]}/></Panel><Panel title="Inspect a batch" subtitle="Record a pass/fail decision and preserve the inspector notes"><form className="form-grid" onSubmit={(e) => submit(e, "/api/batches/"+String(new FormData(e.currentTarget as HTMLFormElement).get("batchId"))+"/inspection", (v) => ({result:v.result,inspectorName:v.inspectorName,notes:v.notes}))}><Field label="Batch" name="batchId" options={batches.map((b: Row) => ({value:b.id,label:b.batchNumber+" · "+b.item?.name+" · "+b.status}))}/><Field label="Inspector" name="inspectorName" defaultValue={user.name}/><Field label="Inspection result" name="result" options={[{value:"PASSED",label:"Pass — release batch"},{value:"FAILED",label:"Fail — keep on quality hold"}]}/><Field label="Notes" name="notes" required={false}/><button className="primary" disabled={busy}>Save inspection →</button></form></Panel></div>}

      {tab === "dispatch" && <div className="content stack"><Panel title="Dispatch queue" subtitle="Only batches released by Quality can enter dispatch"><Table rows={(data.dispatches || []).map((d: Row) => ({...d,lines:d.lines?.length,trackingReference:d.trackingReference || "—"}))} columns={["dispatchNumber","customerName","status","trackingReference","lines"]}/></Panel><Panel title="Prepare a dispatch" subtitle="Select a quality-released batch and quantity"><form className="form-grid" onSubmit={(e) => submit(e, "/api/dispatches", (v) => { const batch=batches.find((b: Row) => b.id===v.batchId); return {dispatchNumber:v.dispatchNumber,customerName:v.customerName,lines:[{batchId:v.batchId,itemId:batch.itemId,quantity:Number(v.quantity)}]}; })}><Field label="Dispatch number" name="dispatchNumber" placeholder="DSP-2026-001"/><Field label="Customer" name="customerName"/><Field label="Released batch" name="batchId" options={batches.filter((b: Row) => b.status === "RELEASED").map((b: Row) => ({value:b.id,label:b.batchNumber+" · "+b.item?.name+" ("+b.quantity+")"}))}/><Field label="Quantity" name="quantity" type="number"/><button className="primary" disabled={busy}>Create dispatch →</button></form></Panel><Panel title="Ship ready dispatches" subtitle="Post stock reduction and tracking reference on shipment"><div className="workflow-list">{(data.dispatches || []).map((d: Row) => <div className="workflow-row" key={d.id}><div><b>{d.dispatchNumber} · {d.customerName}</b><small>{d.status} · {d.lines?.length || 0} line(s)</small></div>{d.status === "READY" && <button className="primary small-btn" onClick={() => {const ref=window.prompt("Enter carrier tracking reference (optional):") || ""; action("/api/dispatches/"+d.id+"/ship","POST",{trackingReference:ref});}}>Mark as shipped</button>}</div>)}</div></Panel></div>}

      {tab === "planning" && <div className="content stack"><div className="two-col"><Panel title="Material requirements planning" subtitle="Explode a demand quantity using the selected BOM"><form className="form-grid" onSubmit={runMrp}><Field label="Finished product" name="product" options={items.filter((i: Row) => i.isFinishedGood).map((i: Row) => ({value:i.id,label:i.sku+" · "+i.name}))}/><label className="field"><span>Planned demand quantity</span><input value={mrpQty} onChange={(e) => setMrpQty(e.target.value)} type="number" min="1" required/></label><button className="primary" disabled={busy}>Run MRP →</button></form></Panel><Panel title="Supplier performance" subtitle="On-time receipts compared with PO expected dates"><button className="secondary" onClick={async () => {try {const r=await request("/api/analytics/supplier-performance",token);setMrpResult(r);}catch(e:any){fail(e.message);}}}>Refresh supplier metrics ↻</button><p className="form-note">Metrics use posted receipts and expected PO dates.</p></Panel></div>
          {mrpResult && <Panel title="Planning and analytics result" subtitle="Calculation output with visible assumptions"><pre className="result-json">{JSON.stringify(mrpResult,null,2)}</pre></Panel>}
          <Panel title="Inventory aging / production yield" subtitle="Analytics endpoints are available in FastAPI; API details are in the OpenAPI documentation"><div className="metric-cards"><div><b>MRP</b><span>Single-level BOM explosion</span></div><div><b>Supplier performance</b><span>Receipt dates vs expected dates</span></div><div><b>Inventory aging</b><span>0–30 / 31–60 / 61–90 / 90+ days</span></div><div><b>Production yield</b><span>Accepted units / produced units</span></div></div></Panel>
        </div>}

      {tab === "audit" && <div className="content stack"><Panel title="Audit history" subtitle="Recent actions across suppliers, inventory and production"><Table rows={data.audit || []} columns={["action","entity","entityId","userId","createdAt"]}/></Panel><Panel title="Inventory movement ledger" subtitle="Append-only evidence for each stock movement"><Table rows={(data.ledger || []).map((l: Row) => ({...l, item:l.item?.sku || l.itemId, warehouse:l.warehouse?.name || l.warehouseId}))} columns={["type","item","warehouse","quantityDelta","reference","createdAt"]}/></Panel></div>}
      <footer className="footer"><span>SupplySphere Operations Suite</span><span>Demo environment · Synthetic data only</span><span>Project 15 · Orion LMS</span></footer>
    </main>
  </div>;
}
