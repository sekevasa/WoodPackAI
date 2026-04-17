import React, { useEffect, useState, useCallback } from 'react';
import { productionApi, ordersApi, mastersApi, holisticPlanApi, conversionApi } from '../api/client';
import { useWebSocketEvent } from '../hooks/useWebSocket';
import { ConversionOrdersTab, ManualPlanModal } from './ConversionOrdersPage';

// ── Types ──────────────────────────────────────────────────────────────────

interface Step {
  sequence: number;
  operation_name: string;
  operation_type: string;
  start_date: string;
  end_date: string;
  duration_days: number;
  total_hours: number;
  machine_type: string | null;
  worker_role: string | null;
  is_seasoning: boolean;
  note: string;
}

interface Job {
  job_id: string;
  bom_id: string;
  quantity: number;
  planned_start: string;
  planned_end: string;
  total_calendar_days: number;
  steps: Step[];
}

interface OrderPlan {
  order_id: string;
  order_number: string;
  customer: string;
  status: string;
  priority: number;
  requested_delivery_date: string;
  committed_delivery_date: string;
  projected_delivery_date: string;
  on_time: boolean;
  feasible: boolean;
  procurement_needed: any[];
  jobs: Job[];
}

interface DayEntry {
  order_number: string;
  customer: string;
  operation: string;
  operation_type: string;
  machine_type: string | null;
  worker_role: string | null;
  hours: number;
}

interface Plan {
  as_of: string;
  plan_start: string;
  total_orders: number;
  orders: OrderPlan[];
  day_calendar: Record<string, DayEntry[]>;
}

// ── Constants ──────────────────────────────────────────────────────────────

const OP_COLORS: Record<string, string> = {
  CUTTING: '#3b82f6',
  SEASONING: '#f59e0b',
  PLANING: '#8b5cf6',
  ASSEMBLY: '#10b981',
  NAILING: '#ef4444',
  HEAT_STAMPING: '#f97316',
  QC: '#6b7280',
};

const opColor = (type: string) => OP_COLORS[type] || '#6b7280';

const STATUS_BADGE: Record<string, { bg: string; color: string }> = {
  CONFIRMED: { bg: '#dcfce7', color: '#16a34a' },
  IN_PRODUCTION: { bg: '#dbeafe', color: '#2563eb' },
  QUOTED: { bg: '#fef9c3', color: '#ca8a04' },
  NEGOTIATION: { bg: '#fce7f3', color: '#db2777' },
};

function badge(status: string) {
  const s = STATUS_BADGE[status] || { bg: '#f3f4f6', color: '#374151' };
  return (
    <span style={{ fontSize: 11, padding: '2px 7px', borderRadius: 10, background: s.bg, color: s.color, fontWeight: 600 }}>
      {status}
    </span>
  );
}

// ── Gantt bar helpers ──────────────────────────────────────────────────────

function dateRange(orders: OrderPlan[]): { min: Date; max: Date } {
  const dates: Date[] = [];
  orders.forEach((o) =>
    o.jobs.forEach((j) => {
      j.steps.forEach((s) => {
        dates.push(new Date(s.start_date), new Date(s.end_date));
      });
    })
  );
  if (!dates.length) {
    const today = new Date();
    return { min: today, max: today };
  }
  return { min: new Date(Math.min(...dates.map((d) => d.getTime()))), max: new Date(Math.max(...dates.map((d) => d.getTime()))) };
}

function daysBetween(a: Date, b: Date) {
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

// ── Sub-components ─────────────────────────────────────────────────────────

function GanttRow({ steps, minDate, totalDays }: { steps: Step[]; minDate: Date; totalDays: number }) {
  return (
    <div style={{ position: 'relative', height: 24, background: '#f9fafb', borderRadius: 4, overflow: 'hidden' }}>
      {steps.map((st, i) => {
        const left = (daysBetween(minDate, new Date(st.start_date)) / totalDays) * 100;
        const width = Math.max(0.5, (st.duration_days / totalDays) * 100);
        return (
          <div
            key={i}
            title={`${st.operation_name}: ${st.start_date} → ${st.end_date} (${st.duration_days}d)`}
            style={{
              position: 'absolute',
              left: `${left}%`,
              width: `${width}%`,
              height: '100%',
              background: opColor(st.operation_type),
              opacity: st.is_seasoning ? 0.5 : 0.85,
              borderRadius: 3,
              cursor: 'default',
            }}
          />
        );
      })}
    </div>
  );
}

function StepsTable({ steps }: { steps: Step[] }) {
  return (
    <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse', marginTop: 8 }}>
      <thead>
        <tr style={{ color: '#6b7280', borderBottom: '1px solid #e5e7eb' }}>
          <th style={{ textAlign: 'left', padding: '4px 8px' }}>#</th>
          <th style={{ textAlign: 'left', padding: '4px 8px' }}>Operation</th>
          <th style={{ textAlign: 'left', padding: '4px 8px' }}>Start</th>
          <th style={{ textAlign: 'left', padding: '4px 8px' }}>End</th>
          <th style={{ textAlign: 'right', padding: '4px 8px' }}>Days</th>
          <th style={{ textAlign: 'right', padding: '4px 8px' }}>Hours</th>
          <th style={{ textAlign: 'left', padding: '4px 8px' }}>Machine</th>
          <th style={{ textAlign: 'left', padding: '4px 8px' }}>Worker</th>
        </tr>
      </thead>
      <tbody>
        {steps.map((st) => (
          <tr key={st.sequence} style={{ borderBottom: '1px solid #f3f4f6' }}>
            <td style={{ padding: '4px 8px', color: '#9ca3af' }}>{st.sequence}</td>
            <td style={{ padding: '4px 8px' }}>
              <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: opColor(st.operation_type), marginRight: 6 }} />
              {st.operation_name}
              {st.is_seasoning && <span style={{ marginLeft: 6, fontSize: 10, color: '#d97706' }}>⏳ seasoning</span>}
            </td>
            <td style={{ padding: '4px 8px', color: '#374151' }}>{st.start_date}</td>
            <td style={{ padding: '4px 8px', color: '#374151' }}>{st.end_date}</td>
            <td style={{ padding: '4px 8px', textAlign: 'right' }}>{st.duration_days}</td>
            <td style={{ padding: '4px 8px', textAlign: 'right', color: '#6b7280' }}>{st.total_hours > 0 ? st.total_hours : '—'}</td>
            <td style={{ padding: '4px 8px', color: '#6b7280' }}>{st.machine_type || '—'}</td>
            <td style={{ padding: '4px 8px', color: '#6b7280' }}>{st.worker_role || '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// ── Order card ─────────────────────────────────────────────────────────────

function OrderCard({
  order,
  minDate,
  totalDays,
  onPriorityChange,
  saving,
  convOrders,
  onViewConversion,
}: {
  order: OrderPlan;
  minDate: Date;
  totalDays: number;
  onPriorityChange: (id: string, p: number) => void;
  saving: boolean;
  convOrders: any[];
  onViewConversion: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const allSteps = order.jobs.flatMap((j) => j.steps);

  return (
    <div style={{ background: '#fff', border: `1px solid ${order.on_time ? '#e5e7eb' : '#fca5a5'}`, borderRadius: 8, marginBottom: 12, overflow: 'hidden' }}>
      {/* Header row */}
      <div
        style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', cursor: 'pointer', borderBottom: expanded ? '1px solid #f3f4f6' : 'none' }}
        onClick={() => setExpanded((v) => !v)}
      >
        {/* Priority control */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }} onClick={(e) => e.stopPropagation()}>
          <button
            disabled={saving || order.priority === 0}
            onClick={() => onPriorityChange(order.order_id, order.priority - 1)}
            style={{ fontSize: 10, lineHeight: 1, padding: '2px 5px', border: '1px solid #d1d5db', borderRadius: 3, cursor: 'pointer', background: '#fff' }}
            title="Increase priority"
          >▲</button>
          <span style={{ fontSize: 11, textAlign: 'center', fontWeight: 700, color: '#6b7280' }}>{order.priority}</span>
          <button
            disabled={saving}
            onClick={() => onPriorityChange(order.order_id, order.priority + 1)}
            style={{ fontSize: 10, lineHeight: 1, padding: '2px 5px', border: '1px solid #d1d5db', borderRadius: 3, cursor: 'pointer', background: '#fff' }}
            title="Decrease priority"
          >▼</button>
        </div>

        {/* Order info */}
        <div style={{ flex: '0 0 160px' }}>
          <div style={{ fontWeight: 700, fontSize: 13 }}>{order.order_number}</div>
          <div style={{ fontSize: 12, color: '#6b7280' }}>{order.customer}</div>
        </div>

        {badge(order.status)}

        {/* Gantt mini-bar */}
        <div style={{ flex: 1 }}>
          <GanttRow steps={allSteps} minDate={minDate} totalDays={totalDays} />
        </div>

        {/* Dates */}
        <div style={{ flex: '0 0 200px', fontSize: 12, textAlign: 'right' }}>
          <div>
            <span style={{ color: '#6b7280' }}>Committed: </span>
            <span>{order.committed_delivery_date || '—'}</span>
          </div>
          <div>
            <span style={{ color: '#6b7280' }}>Projected: </span>
            <span style={{ fontWeight: 700, color: order.on_time ? '#16a34a' : '#dc2626' }}>
              {order.projected_delivery_date}
            </span>
            {!order.on_time && <span style={{ marginLeft: 4, fontSize: 11, color: '#dc2626' }}>⚠ late</span>}
          </div>
        </div>

        <span style={{ fontSize: 16, color: '#9ca3af' }}>{expanded ? '▾' : '▸'}</span>
      </div>

      {/* Expanded detail */}
      {expanded && (
        <div style={{ padding: '12px 16px' }}>
          {!order.feasible && order.procurement_needed.length > 0 && (
            <div style={{ background: '#fef2f2', border: '1px solid #fca5a5', borderRadius: 6, padding: '8px 12px', marginBottom: 12, fontSize: 12 }}>
              <span style={{ fontWeight: 600, color: '#dc2626' }}>Material shortfall — procurement needed: </span>
              {order.procurement_needed.map((p: any) => (
                <span key={p.material_name} style={{ marginLeft: 8 }}>
                  {p.material_name}: {p.shortfall_cft?.toFixed(2)} CFT
                </span>
              ))}
            </div>
          )}

          {order.jobs.map((job, ji) => (
            <div key={job.job_id} style={{ marginBottom: ji < order.jobs.length - 1 ? 16 : 0 }}>
              <div style={{ fontSize: 12, color: '#6b7280', marginBottom: 4 }}>
                Job {ji + 1} — qty {job.quantity} &nbsp;|&nbsp; {job.planned_start} → {job.planned_end} ({job.total_calendar_days} calendar days)
              </div>
              <StepsTable steps={job.steps} />
            </div>
          ))}

          {/* Conversion Order Dependencies */}
          {convOrders.length > 0 && (
            <div style={{ marginTop: 16, background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: 6, padding: '10px 14px' }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: '#1d4ed8', marginBottom: 6 }}>🔗 Depends on Conversion Orders</div>
              <div style={{ fontSize: 11, color: '#6b7280', marginBottom: 6 }}>Material preparation (cutting, planing, HT) is handled by these conversion orders:</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {convOrders.filter((co) => co.status !== 'CANCELLED').slice(0, 5).map((co: any) => (
                  <div key={co.id} style={{ padding: '6px 10px', background: '#fff', borderRadius: 6, border: '1px solid #bfdbfe', fontSize: 12 }}>
                    <span style={{ fontWeight: 600 }}>{co.order_number}</span>
                    <span style={{
                      marginLeft: 6, fontSize: 10, padding: '1px 6px', borderRadius: 8,
                      background: co.status === 'COMPLETED' ? '#dcfce7' : co.status === 'IN_PROGRESS' ? '#fef9c3' : co.status === 'OPEN' ? '#dbeafe' : '#f3f4f6',
                      color: co.status === 'COMPLETED' ? '#16a34a' : co.status === 'IN_PROGRESS' ? '#ca8a04' : co.status === 'OPEN' ? '#2563eb' : '#374151',
                    }}>{co.status}</span>
                    <span style={{ marginLeft: 6, fontSize: 10, color: '#6b7280' }}>{co.total_output_cft?.toFixed(1)} CFT output</span>
                  </div>
                ))}
              </div>
              <button onClick={onViewConversion} style={{ marginTop: 8, fontSize: 11, color: '#1d4ed8', background: 'none', border: 'none', cursor: 'pointer', textDecoration: 'underline', padding: 0 }}>
                View all conversion orders →
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── Day calendar tab ───────────────────────────────────────────────────────

function DayCalendarTab({ calendar }: { calendar: Record<string, DayEntry[]> }) {
  const days = Object.keys(calendar).sort();
  if (!days.length) return <p style={{ color: '#9ca3af', fontSize: 13 }}>No scheduled operations.</p>;

  return (
    <div>
      {days.map((day) => {
        const entries = calendar[day];
        // Group by order
        const byOrder: Record<string, DayEntry[]> = {};
        entries.forEach((e) => {
          byOrder[e.order_number] = byOrder[e.order_number] || [];
          byOrder[e.order_number].push(e);
        });

        return (
          <div key={day} style={{ marginBottom: 12, background: '#fff', border: '1px solid #e5e7eb', borderRadius: 8, overflow: 'hidden' }}>
            <div style={{ background: '#f9fafb', padding: '8px 14px', fontWeight: 700, fontSize: 13, borderBottom: '1px solid #e5e7eb' }}>
              {new Date(day + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}
              <span style={{ marginLeft: 10, fontSize: 11, color: '#6b7280', fontWeight: 400 }}>
                {entries.length} operation{entries.length !== 1 ? 's' : ''}
              </span>
            </div>
            <div style={{ padding: '8px 14px' }}>
              {Object.entries(byOrder).map(([orderNum, ops]) => (
                <div key={orderNum} style={{ marginBottom: 6 }}>
                  <span style={{ fontSize: 12, fontWeight: 600, color: '#374151' }}>{orderNum}</span>
                  <span style={{ fontSize: 11, color: '#9ca3af', marginLeft: 6 }}>{ops[0].customer}</span>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                    {ops.map((op, i) => (
                      <span key={i} style={{
                        fontSize: 11, padding: '2px 8px', borderRadius: 10,
                        background: opColor(op.operation_type) + '22',
                        color: opColor(op.operation_type),
                        border: `1px solid ${opColor(op.operation_type)}44`,
                      }}>
                        {op.operation} {op.machine_type ? `(${op.machine_type})` : ''} — {op.hours}h
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ── Legend ─────────────────────────────────────────────────────────────────

function Legend() {
  return (
    <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
      {Object.entries(OP_COLORS).map(([type, color]) => (
        <span key={type} style={{ fontSize: 11, display: 'flex', alignItems: 'center', gap: 4 }}>
          <span style={{ display: 'inline-block', width: 12, height: 12, borderRadius: 2, background: color }} />
          {type}
        </span>
      ))}
    </div>
  );
}

// ── Add Order Modal ────────────────────────────────────────────────────────

interface OrderItem {
  product_id: string;
  quantity: number;
}

function AddOrderModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [customers, setCustomers] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [customerId, setCustomerId] = useState('');
  const [status, setStatus] = useState('CONFIRMED');
  const [priority, setPriority] = useState(0);
  const [deliveryDate, setDeliveryDate] = useState('');
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<OrderItem[]>([{ product_id: '', quantity: 1 }]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([mastersApi.getCustomers(), mastersApi.getProducts()]).then(([c, p]) => {
      setCustomers(c);
      setProducts(p);
    });
  }, []);

  const addItem = () => setItems((prev) => [...prev, { product_id: '', quantity: 1 }]);
  const removeItem = (i: number) => setItems((prev) => prev.filter((_, idx) => idx !== i));
  const updateItem = (i: number, field: keyof OrderItem, value: any) =>
    setItems((prev) => prev.map((it, idx) => idx === i ? { ...it, [field]: value } : it));

  const submit = async () => {
    if (!customerId) { setError('Select a customer.'); return; }
    if (items.some((it) => !it.product_id || it.quantity < 1)) {
      setError('All line items need a product and quantity ≥ 1.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await ordersApi.createSalesOrder({
        customer_id: customerId,
        status,
        priority,
        committed_delivery_date: deliveryDate || undefined,
        notes: notes || undefined,
        items: items.map((it) => ({ product_id: it.product_id, quantity: it.quantity })),
      });
      onSaved();
      onClose();
    } catch (e: any) {
      setError(e?.response?.data?.detail || 'Failed to create order');
    } finally {
      setSaving(false);
    }
  };

  const overlay: React.CSSProperties = { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 };
  const modal: React.CSSProperties = { background: '#fff', borderRadius: 10, padding: 28, width: 520, maxHeight: '90vh', overflowY: 'auto', boxShadow: '0 8px 32px rgba(0,0,0,0.18)' };
  const label: React.CSSProperties = { display: 'block', fontSize: 12, color: '#374151', marginBottom: 4, marginTop: 14 };
  const inp: React.CSSProperties = { width: '100%', padding: '8px 10px', fontSize: 13, border: '1px solid #d1d5db', borderRadius: 6, boxSizing: 'border-box' };

  return (
    <div style={overlay}>
      <div style={modal}>
        <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 4 }}>Add New Order</div>
        <div style={{ fontSize: 12, color: '#6b7280', marginBottom: 16 }}>Plan recalculates automatically after saving.</div>

        <label style={label}>Customer</label>
        <select value={customerId} onChange={(e) => setCustomerId(e.target.value)} style={inp}>
          <option value="">— select customer —</option>
          {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>

        <div style={{ display: 'flex', gap: 12 }}>
          <div style={{ flex: 1 }}>
            <label style={label}>Status</label>
            <select value={status} onChange={(e) => setStatus(e.target.value)} style={inp}>
              <option value="CONFIRMED">Confirmed</option>
              <option value="IN_PRODUCTION">In Production</option>
              <option value="QUOTED">Quoted</option>
              <option value="NEGOTIATION">Negotiation</option>
            </select>
          </div>
          <div style={{ flex: 1 }}>
            <label style={label}>Priority (0 = highest)</label>
            <input type="number" min={0} value={priority} onChange={(e) => setPriority(parseInt(e.target.value) || 0)} style={inp} />
          </div>
        </div>

        <label style={label}>Committed Delivery Date</label>
        <input type="date" value={deliveryDate} onChange={(e) => setDeliveryDate(e.target.value)} style={inp} />

        <label style={label}>Notes</label>
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} style={{ ...inp, resize: 'vertical' }} />

        {/* Line items */}
        <div style={{ marginTop: 16, marginBottom: 8, fontSize: 13, fontWeight: 600 }}>Line Items</div>
        {items.map((item, i) => (
          <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
            <select
              value={item.product_id}
              onChange={(e) => updateItem(i, 'product_id', e.target.value)}
              style={{ ...inp, flex: 3 }}
            >
              <option value="">— product —</option>
              {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <input
              type="number"
              min={1}
              value={item.quantity}
              onChange={(e) => updateItem(i, 'quantity', parseInt(e.target.value) || 1)}
              style={{ ...inp, flex: 1, textAlign: 'right' }}
              placeholder="Qty"
            />
            {items.length > 1 && (
              <button onClick={() => removeItem(i)} style={{ background: 'none', border: 'none', color: '#dc2626', cursor: 'pointer', fontSize: 16, padding: '0 4px' }}>✕</button>
            )}
          </div>
        ))}
        <button onClick={addItem} style={{ fontSize: 12, color: '#2563eb', background: 'none', border: 'none', cursor: 'pointer', padding: '4px 0' }}>
          + Add line item
        </button>

        {error && <div style={{ color: '#dc2626', fontSize: 12, marginTop: 12 }}>{error}</div>}

        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 20 }}>
          <button onClick={onClose} style={{ padding: '8px 18px', fontSize: 13, background: '#f3f4f6', color: '#374151', border: '1px solid #d1d5db', borderRadius: 6, cursor: 'pointer' }}>
            Cancel
          </button>
          <button onClick={submit} disabled={saving} style={{ padding: '8px 18px', fontSize: 13, background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer' }}>
            {saving ? 'Saving...' : 'Create Order'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Holistic Cutting Plan Tab ──────────────────────────────────────────────
function HolisticCuttingTab() {
  const [planDays, setPlanDays] = useState(7);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [selectedScenario, setSelectedScenario] = useState<string | null>(null);
  const [creatingOrder, setCreatingOrder] = useState<string | null>(null);
  const [orderCreated, setOrderCreated] = useState<Record<string, string>>({});
  const [showManualModal, setShowManualModal] = useState(false);
  const [manualPrefill, setManualPrefill] = useState<any>(null);
  const [selectedPieceKeys, setSelectedPieceKeys] = useState<Set<string>>(new Set());

  const th: React.CSSProperties = { textAlign: 'left', padding: '7px 10px', fontSize: 11, color: '#6b7280', fontWeight: 600, textTransform: 'uppercase', background: '#f9fafb', borderBottom: '1px solid #e5e7eb' };
  const td: React.CSSProperties = { padding: '7px 10px', fontSize: 12, borderBottom: '1px solid #f3f4f6' };

  // Phase 1: Load demand graph (all bom_targets, no scenarios yet)
  const loadDemand = async () => {
    setLoading(true);
    setOrderCreated({});
    try {
      const res = await holisticPlanApi.getPlan(planDays);
      setData(res);
      // Auto-select only items with shortfall (needs_plan from backend)
      const shortfallKeys = new Set<string>(
        (res.bom_targets || [])
          .filter((t: any) => t.needs_plan)
          .map((t: any) => t.piece_key)
      );
      setSelectedPieceKeys(shortfallKeys);
      setSelectedScenario(res.recommended_scenario || null);
    } catch (e: any) {
      alert(e?.response?.data?.detail || e?.message || 'Failed to load demand');
    } finally { setLoading(false); }
  };

  // Phase 2: Generate plan for selected items only
  const generatePlan = async () => {
    setLoading(true);
    setOrderCreated({});
    try {
      const keys = Array.from(selectedPieceKeys);
      const res = await holisticPlanApi.getPlan(planDays, 3.0, undefined, keys);
      setData(res);
      setSelectedScenario(res.recommended_scenario || null);
    } catch (e: any) {
      alert(e?.response?.data?.detail || e?.message || 'Failed to generate plan');
    } finally { setLoading(false); }
  };

  const togglePieceKey = (key: string) => {
    setSelectedPieceKeys(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  };

  const toggleAll = () => {
    const allKeys = (data?.bom_targets || []).map((t: any) => t.piece_key);
    if (selectedPieceKeys.size === allKeys.length) {
      setSelectedPieceKeys(new Set());
    } else {
      setSelectedPieceKeys(new Set(allKeys));
    }
  };

  const scenario = data?.scenarios?.find((s: any) => s.scenario_id === selectedScenario) || data?.scenarios?.[0];

  const createConversionOrder = async (sc: any) => {
    setCreatingOrder(sc.scenario_id);
    try {
      // Transform scenario data into ConversionOrderIn schema
      const inputLots = (sc.processing_plan || []).map((lot: any) => ({
        inventory_id: lot.inventory_id || null,
        material_id: lot.material_id || null,
        material_name: lot.material_name,
        length_mm: lot.length_mm || 0,
        width_mm: lot.width_mm || 0,
        thickness_mm: lot.thickness_mm || 0,
        qty_pcs: lot.qty_boards || 1,
        qty_cft: lot.qty_cft_to_pick || 0,
      }));

      const steps: any[] = [];
      const outputPieces: any[] = [];

      (sc.processing_plan || []).forEach((lot: any, lotIdx: number) => {
        // Use detailed_steps if available (new format with per-step CFT reconciliation)
        if (lot.detailed_steps?.length) {
          lot.detailed_steps.forEach((ds: any) => {
            steps.push({
              input_lot_index: lotIdx,
              sequence: steps.length + 1,
              operation: ds.operation,
              input_length_mm: ds.input_length_mm || 0,
              input_width_mm: ds.input_width_mm || 0,
              input_thickness_mm: ds.input_thickness_mm || 0,
              input_qty: ds.input_qty || 1,
              input_cft: ds.input_cft || 0,
              output_cft: ds.output_cft || 0,
              num_cuts: ds.num_cuts || 0,
              kerf_loss_cft: ds.kerf_loss_cft || 0,
              size_waste_cft: ds.size_waste_cft || 0,
              kerf_mm: ds.kerf_mm || 3,
            });
            const stepIdx = steps.length - 1;
            (ds.output_pieces || []).forEach((p: any) => {
              outputPieces.push({
                step_index: stepIdx,
                input_lot_index: lotIdx,
                length_mm: p.length_mm || 0,
                width_mm: p.width_mm || 0,
                thickness_mm: p.thickness_mm || 0,
                qty: p.qty || 1,
                classification: p.classification || 'RAW',
                tag: p.tag || null,
                bom_piece_key: p.bom_piece_key || null,
                heat_treated: p.heat_treated || false,
                volume_cft: p.volume_cft || 0,
              });
            });
          });
        } else {
          // Fallback: old format (flat operations list)
          (lot.operations || []).forEach((op: string, opIdx: number) => {
            steps.push({
              input_lot_index: lotIdx,
              sequence: steps.length + 1,
              operation: op,
              input_length_mm: lot.length_mm || 0,
              input_width_mm: lot.width_mm || 0,
              input_thickness_mm: lot.thickness_mm || 0,
              input_qty: 1,
              kerf_loss_cft: (lot.kerf_waste_cft || 0) / (lot.operations?.length || 1),
            });
            const stepIdx = steps.length - 1;
            if (opIdx === (lot.operations || []).length - 1) {
              (lot.output_pieces || []).forEach((p: any) => {
                outputPieces.push({
                  step_index: stepIdx,
                  input_lot_index: lotIdx,
                  length_mm: p.length_mm || 0,
                  width_mm: p.width_mm || 0,
                  thickness_mm: p.thickness_mm || 0,
                  qty: p.qty || 1,
                  classification: p.classification || 'MATERIAL',
                  bom_piece_key: p.bom_piece_key || null,
                  heat_treated: p.heat_treatment_required || false,
                  volume_cft: p.volume_cft || 0,
                });
              });
            }
          });
        }
      });

      const res = await conversionApi.create({
        scenario_id: sc.scenario_id,
        source: 'SYSTEM',
        planning_horizon_days: planDays,
        notes: `Created from holistic plan scenario: ${sc.label}`,
        input_lots: inputLots,
        steps,
        output_pieces: outputPieces,
        dependent_order_ids: [],
      });
      setOrderCreated((prev) => ({ ...prev, [sc.scenario_id]: res.order_number }));
      // Reload demand graph with current selection to reflect the new conversion order
      try {
        const keys = Array.from(selectedPieceKeys);
        const refreshed = await holisticPlanApi.getPlan(planDays, 3.0, undefined, keys.length > 0 ? keys : undefined);
        setData(refreshed);
        // Update selection based on refreshed shortfall data
        const newShortfallKeys = new Set<string>(
          (refreshed.bom_targets || [])
            .filter((t: any) => t.needs_plan)
            .map((t: any) => t.piece_key)
        );
        setSelectedPieceKeys(newShortfallKeys);
        setSelectedScenario(refreshed.recommended_scenario || null);
      } catch { /* ignore refresh failure */ }
    } catch (e: any) {
      alert(e?.response?.data?.detail || 'Failed to create conversion order');
    } finally {
      setCreatingOrder(null);
    }
  };

  const copyToManual = (sc: any) => {
    const prefill = {
      order: { order_number: sc.label, source: 'SYSTEM', total_input_cft: 0, total_output_cft: 0, total_waste_pct: sc.summary?.total_waste_pct || 0, total_operations: sc.summary?.total_operations || 0, kerf_mm: 3 },
      input_lots: (sc.processing_plan || []).map((lot: any) => ({
        inventory_id: lot.inventory_id || null, material_name: lot.material_name,
        length_mm: lot.length_mm || 0, width_mm: lot.width_mm || 0, thickness_mm: lot.thickness_mm || 0, qty_pcs: lot.qty_boards || 1, qty_cft: lot.qty_cft_to_pick || 0,
      })),
      steps: [] as any[], output_pieces: [] as any[],
    };
    (sc.processing_plan || []).forEach((lot: any, lotIdx: number) => {
      if (lot.detailed_steps?.length) {
        lot.detailed_steps.forEach((ds: any) => {
          prefill.steps.push({
            input_lot_index: lotIdx, operation: ds.operation,
            input_length_mm: ds.input_length_mm || 0, input_width_mm: ds.input_width_mm || 0, input_thickness_mm: ds.input_thickness_mm || 0,
            input_qty: ds.input_qty || 1, num_cuts: ds.num_cuts || 0,
            input_cft: ds.input_cft || 0, output_cft: ds.output_cft || 0,
            kerf_loss_cft: ds.kerf_loss_cft || 0, size_waste_cft: ds.size_waste_cft || 0,
          });
          (ds.output_pieces || []).forEach((p: any) => {
            prefill.output_pieces.push({
              step_index: prefill.steps.length - 1, input_lot_index: lotIdx,
              length_mm: p.length_mm || 0, width_mm: p.width_mm || 0, thickness_mm: p.thickness_mm || 0,
              qty: p.qty || 1, classification: p.classification || 'RAW', tag: p.tag || '',
              bom_piece_key: p.bom_piece_key || null, volume_cft: p.volume_cft || 0,
            });
          });
        });
      } else {
        (lot.operations || []).forEach((op: string, opIdx: number) => {
          prefill.steps.push({ input_lot_index: lotIdx, operation: op, input_length_mm: lot.length_mm || 0, input_width_mm: lot.width_mm || 0, input_thickness_mm: lot.thickness_mm || 0, input_qty: 1, kerf_loss_cft: (lot.kerf_waste_cft || 0) / (lot.operations?.length || 1) });
          if (opIdx === (lot.operations || []).length - 1) {
            (lot.output_pieces || []).forEach((p: any) => {
              prefill.output_pieces.push({ step_index: prefill.steps.length - 1, input_lot_index: lotIdx, length_mm: p.length_mm || 0, width_mm: p.width_mm || 0, thickness_mm: p.thickness_mm || 0, qty: p.qty || 1, classification: p.classification || 'MATERIAL', bom_piece_key: p.bom_piece_key || null, volume_cft: p.volume_cft || 0 });
            });
          }
        });
      }
    });
    setManualPrefill(prefill);
    setShowManualModal(true);
  };

  const opColor = (op: string) => {
    const map: Record<string, string> = {
      HT: '#d97706', CUT_LENGTH: '#2563eb', CUT_WIDTH: '#7c3aed',
      CUT_THICKNESS: '#0891b2', PLANE: '#16a34a',
    };
    return map[op] || '#6b7280';
  };

  return (
    <div>
      {/* Controls */}
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 20, background: '#fff', border: '1px solid #e5e7eb', borderRadius: 8, padding: '12px 16px' }}>
        <div style={{ fontSize: 13, fontWeight: 600 }}>Planning Horizon:</div>
        <select value={planDays} onChange={(e) => setPlanDays(Number(e.target.value))}
          style={{ padding: '6px 10px', fontSize: 13, border: '1px solid #d1d5db', borderRadius: 6 }}>
          {[3, 5, 7, 10, 14, 21, 30].map((d) => <option key={d} value={d}>{d} days</option>)}
        </select>
        <button onClick={loadDemand} disabled={loading}
          style={{ padding: '7px 18px', background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontWeight: 600, fontSize: 13 }}>
          {loading ? 'Loading…' : '⚙ Load Demand'}
        </button>
        <div style={{ fontSize: 12, color: '#6b7280' }}>
          Loads BOM demand from active orders. Select items, then generate the cutting plan.
        </div>
      </div>

      {!data && !loading && (
        <div style={{ textAlign: 'center', color: '#9ca3af', padding: 48, fontSize: 13 }}>
          Click "Load Demand" to see BOM requirements from active orders, then select items to plan.
        </div>
      )}

      {data && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Header stats */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
            {[
              { label: 'Orders in scope', value: data.orders_in_scope },
              { label: 'BOM piece types', value: data.bom_targets?.length || 0 },
              { label: 'Inventory lots', value: data.inventory_lots_available || 0 },
            ].map((s) => (
              <div key={s.label} style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 8, padding: '12px 14px', textAlign: 'center' }}>
                <div style={{ fontSize: 22, fontWeight: 800, color: '#1d4ed8' }}>{s.value}</div>
                <div style={{ fontSize: 11, color: '#6b7280', marginTop: 3 }}>{s.label}</div>
              </div>
            ))}
          </div>

          {/* ── Demand Graph — select/deselect BOM items to plan ── */}
          <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 8, padding: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <div>
                <div style={{ fontSize: 13, fontWeight: 700 }}>Demand Graph</div>
                <div style={{ fontSize: 11, color: '#6b7280' }}>Items with shortfall (Required &gt; Available + Projected) are auto-selected. Adjust as needed.</div>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <span style={{ fontSize: 12, color: '#6b7280' }}>{selectedPieceKeys.size} of {data.bom_targets?.length || 0} selected</span>
                <button onClick={toggleAll}
                  style={{ padding: '4px 12px', fontSize: 11, background: '#f3f4f6', color: '#374151', border: '1px solid #d1d5db', borderRadius: 4, cursor: 'pointer' }}>
                  {selectedPieceKeys.size === (data.bom_targets?.length || 0) ? 'Deselect All' : 'Select All'}
                </button>
                <button onClick={generatePlan} disabled={loading || selectedPieceKeys.size === 0}
                  style={{ padding: '5px 16px', fontSize: 12, background: selectedPieceKeys.size === 0 ? '#d1d5db' : '#1d4ed8', color: '#fff', border: 'none', borderRadius: 6, cursor: selectedPieceKeys.size === 0 ? 'not-allowed' : 'pointer', fontWeight: 600 }}>
                  {loading ? 'Generating…' : `⚙ Generate Plan (${selectedPieceKeys.size} items)`}
                </button>
              </div>
            </div>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  <th style={{ ...th, width: 36 }}>
                    <input type="checkbox" checked={selectedPieceKeys.size === (data.bom_targets?.length || 0) && selectedPieceKeys.size > 0}
                      onChange={toggleAll} style={{ cursor: 'pointer' }} />
                  </th>
                  <th style={th}>Piece Key</th>
                  <th style={th}>Dimensions</th>
                  <th style={{ ...th, textAlign: 'right' }}>Required</th>
                  <th style={{ ...th, textAlign: 'right' }}>Available</th>
                  <th style={{ ...th, textAlign: 'right' }}>Projected</th>
                  <th style={{ ...th, textAlign: 'right' }}>Shortfall</th>
                  <th style={th}>HT</th>
                  <th style={{ ...th, textAlign: 'right' }}>Orders</th>
                  <th style={th}>Status</th>
                </tr>
              </thead>
              <tbody>
                {(data.bom_targets || []).map((t: any) => {
                  const isSelected = selectedPieceKeys.has(t.piece_key);
                  const avail = t.available_qty || 0;
                  const proj = t.projected_qty || 0;
                  const shortfall = t.shortfall || 0;
                  const covered = avail + proj;
                  const pct = t.total_qty > 0 ? Math.min(100, Math.round(covered / t.total_qty * 100)) : 100;
                  const isCovered = shortfall === 0;
                  return (
                    <tr key={t.piece_key}
                      onClick={() => togglePieceKey(t.piece_key)}
                      style={{ cursor: 'pointer', background: isSelected ? '#eff6ff' : isCovered ? '#f0fdf4' : '#fff', opacity: isSelected ? 1 : 0.6, borderBottom: '1px solid #f3f4f6' }}
                      onMouseEnter={(e) => { e.currentTarget.style.opacity = '1'; }}
                      onMouseLeave={(e) => { e.currentTarget.style.opacity = isSelected ? '1' : '0.6'; }}>
                      <td style={{ ...td, width: 36 }}>
                        <input type="checkbox" checked={isSelected} onChange={() => togglePieceKey(t.piece_key)}
                          onClick={(e) => e.stopPropagation()} style={{ cursor: 'pointer' }} />
                      </td>
                      <td style={{ ...td, fontFamily: 'monospace', fontSize: 11, fontWeight: 600 }}>{t.piece_key}</td>
                      <td style={{ ...td, fontFamily: 'monospace', fontSize: 11 }}>{t.dimensions_mm}</td>
                      <td style={{ ...td, textAlign: 'right', fontWeight: 600 }}>{t.total_qty}</td>
                      <td style={{ ...td, textAlign: 'right', color: avail > 0 ? '#16a34a' : '#9ca3af', fontWeight: avail > 0 ? 600 : 400 }}>{avail}</td>
                      <td style={{ ...td, textAlign: 'right', color: proj > 0 ? '#2563eb' : '#9ca3af', fontWeight: proj > 0 ? 600 : 400 }}>
                        {proj > 0 ? proj : '—'}
                        {proj > 0 && <span style={{ fontSize: 9, color: '#6b7280', marginLeft: 2 }}>⏳</span>}
                      </td>
                      <td style={{ ...td, textAlign: 'right', fontWeight: 700, color: shortfall > 0 ? '#dc2626' : '#16a34a' }}>
                        {shortfall > 0 ? shortfall : '—'}
                      </td>
                      <td style={td}>{t.heat_treatment_required ? '🔥' : '—'}</td>
                      <td style={{ ...td, textAlign: 'right', fontSize: 11, color: '#6b7280' }}>{t.source_orders?.length || 0}</td>
                      <td style={{ ...td, width: 130 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <div style={{ flex: 1, height: 6, background: '#e5e7eb', borderRadius: 3 }}>
                            <div style={{ width: `${pct}%`, height: '100%', background: isCovered ? '#16a34a' : pct > 50 ? '#d97706' : '#dc2626', borderRadius: 3 }} />
                          </div>
                          <span style={{ fontSize: 10, color: isCovered ? '#16a34a' : '#dc2626', fontWeight: 600, minWidth: 28 }}>
                            {isCovered ? '✓' : `${pct}%`}
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {/* Summary bar */}
            {(() => {
              const all = data.bom_targets || [];
              const selected = all.filter((t: any) => selectedPieceKeys.has(t.piece_key));
              const totalShortfall = selected.reduce((s: number, t: any) => s + (t.shortfall || 0), 0);
              const coveredCount = all.filter((t: any) => !t.needs_plan).length;
              const shortfallCount = all.filter((t: any) => t.needs_plan).length;
              return (
                <div style={{ display: 'flex', gap: 16, marginTop: 10, padding: '8px 12px', background: '#f0f9ff', borderRadius: 6, fontSize: 12, flexWrap: 'wrap' }}>
                  <span>✓ Covered: <span style={{ fontWeight: 700, color: '#16a34a' }}>{coveredCount}</span></span>
                  <span>⚠ Shortfall: <span style={{ fontWeight: 700, color: '#dc2626' }}>{shortfallCount}</span></span>
                  <span>|</span>
                  <span>Selected: <span style={{ fontWeight: 700 }}>{selected.length}</span> items</span>
                  <span>Total shortfall: <span style={{ fontWeight: 700, color: '#dc2626' }}>{totalShortfall} pcs</span></span>
                </div>
              );
            })()}
          </div>

          {/* Scenario selector */}
          {data.scenarios?.length > 0 && (
          <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 8, padding: 16 }}>
            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 12 }}>What-If Scenarios — select to compare</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10 }}>
              {data.scenarios?.map((s: any) => (
                <div key={s.scenario_id}
                  onClick={() => setSelectedScenario(s.scenario_id)}
                  style={{ border: `2px solid ${selectedScenario === s.scenario_id ? '#1d4ed8' : '#e5e7eb'}`, borderRadius: 8, padding: 14, cursor: 'pointer', background: selectedScenario === s.scenario_id ? '#eff6ff' : '#fff', position: 'relative' }}>
                  {s.recommended && (
                    <div style={{ position: 'absolute', top: 8, right: 8, fontSize: 10, background: '#16a34a', color: '#fff', borderRadius: 8, padding: '2px 7px', fontWeight: 700 }}>★ Recommended</div>
                  )}
                  <div style={{ fontSize: 14, fontWeight: 700, color: selectedScenario === s.scenario_id ? '#1d4ed8' : '#374151', marginBottom: 4 }}>{s.label}</div>
                  <div style={{ fontSize: 11, color: '#6b7280', marginBottom: 10 }}>{s.description}</div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                    {[
                      { label: 'Total waste', value: `${s.summary.total_waste_pct}%`, alert: s.summary.total_waste_pct > 25 },
                      { label: 'Kerf waste', value: `${s.summary.kerf_waste_pct}%` },
                      { label: 'Size waste', value: `${s.summary.size_waste_pct}%` },
                      { label: 'Operations', value: s.summary.total_operations },
                    ].map((m) => (
                      <div key={m.label} style={{ background: '#f9fafb', borderRadius: 5, padding: '5px 8px', textAlign: 'center' }}>
                        <div style={{ fontSize: 14, fontWeight: 700, color: (m as any).alert ? '#dc2626' : '#374151' }}>{m.value}</div>
                        <div style={{ fontSize: 10, color: '#9ca3af' }}>{m.label}</div>
                      </div>
                    ))}
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 10 }}>
                    {orderCreated[s.scenario_id] && (
                      <div style={{ fontSize: 11, color: '#16a34a', fontWeight: 600, textAlign: 'center' }}>
                        ✓ Created: {orderCreated[s.scenario_id]}
                      </div>
                    )}
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        onClick={(e) => { e.stopPropagation(); createConversionOrder(s); }}
                        disabled={creatingOrder === s.scenario_id}
                        style={{ flex: 1, padding: '6px 8px', fontSize: 11, background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontWeight: 600, opacity: creatingOrder === s.scenario_id ? 0.6 : 1 }}>
                        {creatingOrder === s.scenario_id ? '…' : '📋 Create Order'}
                      </button>
                      <button
                        onClick={(e) => { e.stopPropagation(); copyToManual(s); }}
                        style={{ flex: 1, padding: '6px 8px', fontSize: 11, background: '#eff6ff', color: '#1d4ed8', border: '1px solid #bfdbfe', borderRadius: 6, cursor: 'pointer', fontWeight: 600 }}>
                        ✏ Copy &amp; Create
                      </button>
                    </div>
                  </div>
                </div>
              ))}
              {/* Manual Plan card */}
              <div
                onClick={() => setSelectedScenario('manual')}
                style={{ border: `2px solid ${selectedScenario === 'manual' ? '#7c3aed' : '#e5e7eb'}`, borderRadius: 8, padding: 14, cursor: 'pointer', background: selectedScenario === 'manual' ? '#f5f3ff' : '#fff', display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', minHeight: 180 }}>
                <div style={{ fontSize: 32, marginBottom: 8 }}>✏️</div>
                <div style={{ fontSize: 14, fontWeight: 700, color: selectedScenario === 'manual' ? '#7c3aed' : '#374151', marginBottom: 4 }}>Manual Plan</div>
                <div style={{ fontSize: 11, color: '#6b7280', textAlign: 'center', marginBottom: 12 }}>Create a custom conversion plan from scratch or copy from a scenario</div>
                <button
                  onClick={(e) => { e.stopPropagation(); setShowManualModal(true); }}
                  style={{ padding: '6px 14px', fontSize: 12, background: '#7c3aed', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontWeight: 600 }}>
                  + Create Manual Plan
                </button>
              </div>
            </div>
          </div>
          )}

          {/* Selected scenario detail */}
          {scenario && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {/* BOM-ready stock */}
              {scenario.bom_ready_stock?.length > 0 && (
                <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 8, padding: 16 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: '#15803d', marginBottom: 10 }}>
                    ✓ BOM-Ready Stock — {scenario.bom_ready_stock.length} lots (no processing needed)
                  </div>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead><tr>
                      <th style={th}>Material</th><th style={th}>Dimensions</th>
                      <th style={th}>Covers BOM Piece</th><th style={th}>Qty Allocated</th><th style={th}>CFT</th>
                    </tr></thead>
                    <tbody>
                      {scenario.bom_ready_stock.map((r: any, i: number) => (
                        <tr key={i}>
                          <td style={{ ...td, fontWeight: 600 }}>{r.material_name}</td>
                          <td style={{ ...td, fontFamily: 'monospace' }}>{r.dimensions_mm}</td>
                          <td style={{ ...td, fontSize: 11, color: '#6b7280' }}>{r.covers_piece}</td>
                          <td style={td}>{r.qty_allocated}</td>
                          <td style={td}>{r.cft_allocated}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Processing plan — detailed spreadsheet view per lot */}
              {scenario.processing_plan?.length > 0 && (
                <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 8, padding: 16 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 10 }}>
                    ⚙ Processing Plan — {scenario.processing_plan.length} lots to process
                  </div>
                  {scenario.processing_plan.map((lot: any, lotIdx: number) => {
                    const detailedSteps = lot.detailed_steps || [];
                    const hasDetailed = detailedSteps.length > 0;
                    // Fallback: old format
                    const fallbackSteps = lot.steps || lot.operations?.map((op: string, idx: number) => ({ operation: op, sequence: idx + 1, kerf_loss_cft: (lot.kerf_waste_cft || 0) / (lot.operations?.length || 1), size_waste_cft: idx === (lot.operations?.length || 1) - 1 ? (lot.size_waste_cft || 0) : 0 })) || [];
                    const pieces = lot.output_pieces || [];
                    return (
                      <div key={lotIdx} style={{ border: '1px solid #e5e7eb', borderRadius: 6, marginBottom: 12, overflow: 'hidden' }}>
                        {/* Lot header */}
                        <div style={{ background: '#f9fafb', padding: '10px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <div>
                            <span style={{ fontWeight: 700, fontSize: 13 }}>📦 {lot.material_name}</span>
                            <span style={{ fontFamily: 'monospace', fontSize: 11, color: '#6b7280', marginLeft: 8 }}>{lot.dimensions_mm}</span>
                          </div>
                          <div style={{ display: 'flex', gap: 12, fontSize: 12 }}>
                            <span>Input: <span style={{ fontWeight: 600 }}>{lot.qty_boards || '—'} pcs</span> / <span style={{ fontWeight: 600 }}>{lot.detailed_steps?.[0]?.input_cft?.toFixed(2) || lot.qty_cft_to_pick} CFT</span></span>
                            <span style={{ color: '#16a34a' }}>Useful: {lot.useful_cft} CFT</span>
                            <span style={{ color: '#d97706' }}>Kerf: {lot.kerf_waste_cft} CFT</span>
                            <span style={{ color: '#dc2626' }}>Size waste: {lot.size_waste_cft} CFT</span>
                          </div>
                        </div>

                        {hasDetailed ? (
                          /* ── Detailed spreadsheet view ── */
                          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                            <thead>
                              <tr>
                                <th style={th}>#</th>
                                <th style={th}>Input Plank</th>
                                <th style={{ ...th, textAlign: 'right' }}>Qty (Pcs)</th>
                                <th style={{ ...th, textAlign: 'right' }}>Input CFT</th>
                                <th style={th}>Operation</th>
                                <th style={{ ...th, textAlign: 'right' }}># Cuts</th>
                                <th style={th}>Output Planks</th>
                                <th style={{ ...th, textAlign: 'right' }}>Out Qty</th>
                                <th style={{ ...th, textAlign: 'right' }}>Out CFT</th>
                                <th style={th}>Tag</th>
                                <th style={{ ...th, textAlign: 'right' }}>Kerf (CFT)</th>
                                <th style={{ ...th, textAlign: 'right' }}>Size Waste</th>
                              </tr>
                            </thead>
                            <tbody>
                              {detailedSteps.map((ds: any) => {
                                const outs = ds.output_pieces || [];
                                const rowCount = Math.max(outs.length, 1);
                                if (outs.length === 0) {
                                  return (
                                    <tr key={ds.sequence} style={{ borderTop: '1px solid #e5e7eb' }}>
                                      <td style={{ ...td, fontWeight: 700, color: '#6b7280' }}>{ds.sequence}</td>
                                      <td style={{ ...td, fontFamily: 'monospace', fontSize: 11 }}>{ds.input_length_mm}×{ds.input_width_mm}×{ds.input_thickness_mm}mm</td>
                                      <td style={{ ...td, textAlign: 'right' }}>{ds.input_qty}</td>
                                      <td style={{ ...td, textAlign: 'right', fontWeight: 600 }}>{ds.input_cft?.toFixed(2)}</td>
                                      <td style={td}><span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 10, background: `${opColor(ds.operation)}20`, color: opColor(ds.operation), fontWeight: 700 }}>{ds.operation}</span></td>
                                      <td style={{ ...td, textAlign: 'right' }}>{ds.num_cuts || '—'}</td>
                                      <td colSpan={4} style={{ ...td, color: '#9ca3af' }}>—</td>
                                      <td style={{ ...td, textAlign: 'right', color: '#d97706' }}>{ds.kerf_loss_cft ? ds.kerf_loss_cft.toFixed(4) : '—'}</td>
                                      <td style={{ ...td, textAlign: 'right', color: '#dc2626' }}>{ds.size_waste_cft ? ds.size_waste_cft.toFixed(4) : '—'}</td>
                                    </tr>
                                  );
                                }
                                return outs.map((o: any, oi: number) => {
                                  const clsMap: Record<string, { icon: string; bg: string; color: string }> = {
                                    BOM_SIZE: { icon: '🟢', bg: '#dcfce7', color: '#15803d' },
                                    MATERIAL: { icon: '🟡', bg: '#fef9c3', color: '#92400e' },
                                    RAW: { icon: '🔵', bg: '#dbeafe', color: '#1d4ed8' },
                                    SCRAP: { icon: '🔴', bg: '#fee2e2', color: '#dc2626' },
                                  };
                                  const cls = clsMap[o.classification] || clsMap.SCRAP;
                                  return (
                                    <tr key={`${ds.sequence}-${oi}`} style={{ borderTop: oi === 0 ? '1px solid #e5e7eb' : 'none' }}>
                                      {oi === 0 && (
                                        <>
                                          <td rowSpan={rowCount} style={{ ...td, fontWeight: 700, color: '#6b7280', verticalAlign: 'top' }}>{ds.sequence}</td>
                                          <td rowSpan={rowCount} style={{ ...td, fontFamily: 'monospace', fontSize: 11, verticalAlign: 'top' }}>{ds.input_length_mm}×{ds.input_width_mm}×{ds.input_thickness_mm}mm</td>
                                          <td rowSpan={rowCount} style={{ ...td, textAlign: 'right', verticalAlign: 'top' }}>{ds.input_qty}</td>
                                          <td rowSpan={rowCount} style={{ ...td, textAlign: 'right', fontWeight: 600, verticalAlign: 'top' }}>{ds.input_cft?.toFixed(2)}</td>
                                          <td rowSpan={rowCount} style={{ ...td, verticalAlign: 'top' }}><span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 10, background: `${opColor(ds.operation)}20`, color: opColor(ds.operation), fontWeight: 700 }}>{ds.operation}</span></td>
                                          <td rowSpan={rowCount} style={{ ...td, textAlign: 'right', verticalAlign: 'top' }}>{ds.num_cuts || '—'}</td>
                                        </>
                                      )}
                                      <td style={{ ...td, fontFamily: 'monospace', fontSize: 11 }}>{o.length_mm}×{o.width_mm}×{o.thickness_mm}mm</td>
                                      <td style={{ ...td, textAlign: 'right' }}>{o.qty}</td>
                                      <td style={{ ...td, textAlign: 'right', color: o.classification === 'SCRAP' ? '#9ca3af' : undefined }}>
                                        {o.classification === 'SCRAP' ? '—' : o.volume_cft?.toFixed(2)}
                                      </td>
                                      <td style={td}><span style={{ fontSize: 10, padding: '1px 6px', borderRadius: 8, background: cls.bg, color: cls.color, fontWeight: 600 }}>{cls.icon} {o.tag || o.classification}</span></td>
                                      {oi === 0 && (
                                        <>
                                          <td rowSpan={rowCount} style={{ ...td, textAlign: 'right', color: '#d97706', fontWeight: 600, verticalAlign: 'top' }}>{ds.kerf_loss_cft ? ds.kerf_loss_cft.toFixed(4) : '—'}</td>
                                          <td rowSpan={rowCount} style={{ ...td, textAlign: 'right', color: '#dc2626', fontWeight: 600, verticalAlign: 'top' }}>
                                            {(() => {
                                              const stepScrap = (ds.output_pieces || []).filter((p: any) => p.classification === 'SCRAP').reduce((s: number, p: any) => s + (p.volume_cft || 0), 0);
                                              const totalWaste = (ds.size_waste_cft || 0) + stepScrap;
                                              return totalWaste > 0 ? totalWaste.toFixed(4) : '—';
                                            })()}
                                          </td>
                                        </>
                                      )}
                                    </tr>
                                  );
                                });
                              })}
                            </tbody>
                            <tfoot>
                              {/* Reconciliation row — net output = output minus what feeds next step */}
                              {(() => {
                                // Build a map of what each step consumes as input: "LxWxT" -> qty consumed
                                const inputConsumed: Record<string, number> = {};
                                detailedSteps.forEach((ds: any) => {
                                  const ik = `${Math.round(ds.input_length_mm)}x${Math.round(ds.input_width_mm)}x${Math.round(ds.input_thickness_mm)}`;
                                  inputConsumed[ik] = (inputConsumed[ik] || 0) + (ds.input_qty || 0);
                                });
                                // For each output piece, subtract consumed qty to get net qty
                                const allOuts = detailedSteps.flatMap((ds: any) => (ds.output_pieces || []).map((o: any) => ({ ...o, step_seq: ds.sequence })));
                                let netOutputCft = 0;
                                let scrapCft = 0;
                                const consumedTracker: Record<string, number> = {};
                                // First pass: track how much of each output dimension is consumed by subsequent steps
                                // We subtract the FIRST step's input (the raw plank) since that's the original input, not an output
                                const firstStep = detailedSteps[0];
                                if (firstStep) {
                                  const fk = `${Math.round(firstStep.input_length_mm)}x${Math.round(firstStep.input_width_mm)}x${Math.round(firstStep.input_thickness_mm)}`;
                                  consumedTracker[fk] = (consumedTracker[fk] || 0) + (firstStep.input_qty || 0);
                                }
                                // Subsequent steps consume outputs from previous steps
                                detailedSteps.slice(1).forEach((ds: any) => {
                                  const ik = `${Math.round(ds.input_length_mm)}x${Math.round(ds.input_width_mm)}x${Math.round(ds.input_thickness_mm)}`;
                                  consumedTracker[ik] = (consumedTracker[ik] || 0) + (ds.input_qty || 0);
                                });

                                allOuts.forEach((o: any) => {
                                  if (o.classification === 'SCRAP') {
                                    scrapCft += (o.volume_cft || 0);
                                    return;
                                  }
                                  const ok = `${Math.round(o.length_mm)}x${Math.round(o.width_mm)}x${Math.round(o.thickness_mm)}`;
                                  const consumed = consumedTracker[ok] || 0;
                                  const netQty = Math.max(0, (o.qty || 0) - consumed);
                                  // Once consumed, clear the tracker so we don't double-subtract
                                  if (consumed > 0) {
                                    consumedTracker[ok] = Math.max(0, consumed - (o.qty || 0));
                                  }
                                  if (netQty > 0) {
                                    const perPieceCft = o.qty > 0 ? (o.volume_cft || 0) / o.qty : 0;
                                    netOutputCft += netQty * perPieceCft;
                                  }
                                });

                                const totalKerf = detailedSteps.reduce((s: number, ds: any) => s + (ds.kerf_loss_cft || 0), 0);
                                const totalSizeWaste = detailedSteps.reduce((s: number, ds: any) => s + (ds.size_waste_cft || 0), 0) + scrapCft;
                                const totalLoss = totalKerf + totalSizeWaste;
                                const inputCft = detailedSteps.length > 0 ? (detailedSteps[0].input_cft || lot.qty_cft_to_pick || 0) : (lot.qty_cft_to_pick || 0);
                                const diff = Math.abs(inputCft - netOutputCft - totalLoss);
                                const ok = diff < 0.05;
                                return (
                                  <>
                                    <tr style={{ background: '#f0f9ff', borderTop: '2px solid #1d4ed8' }}>
                                      <td colSpan={3} style={{ ...td, fontWeight: 700, fontSize: 11 }}>TOTAL</td>
                                      <td style={{ ...td, textAlign: 'right', fontWeight: 700 }}>{inputCft.toFixed(2)}</td>
                                      <td colSpan={2} style={td}></td>
                                      <td colSpan={2} style={{ ...td, fontSize: 11, fontWeight: 600 }}>
                                        Net Output (BOM + unused Raw)
                                      </td>
                                      <td style={{ ...td, textAlign: 'right', fontWeight: 700 }}>{netOutputCft.toFixed(2)}</td>
                                      <td style={td}></td>
                                      <td style={{ ...td, textAlign: 'right', fontWeight: 700, color: '#d97706' }}>{totalKerf.toFixed(4)}</td>
                                      <td style={{ ...td, textAlign: 'right', fontWeight: 700, color: '#dc2626' }}>{totalSizeWaste.toFixed(4)}{scrapCft > 0 ? ` (scrap: ${scrapCft.toFixed(4)})` : ''}</td>
                                    </tr>
                                    <tr style={{ background: ok ? '#f0fdf4' : '#fef2f2' }}>
                                      <td colSpan={12} style={{ ...td, fontSize: 11, fontWeight: 600, color: ok ? '#16a34a' : '#dc2626' }}>
                                        {ok ? '✓' : '⚠'} Input ({inputCft.toFixed(4)}) = Net Output ({netOutputCft.toFixed(4)}) + Loss ({totalLoss.toFixed(4)})
                                        {!ok && ` — Δ ${diff.toFixed(4)} CFT`}
                                      </td>
                                    </tr>
                                  </>
                                );
                              })()}
                            </tfoot>
                          </table>
                        ) : (
                          /* ── Fallback: old flat view ── */
                          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                            <thead>
                              <tr>
                                <th style={th}>#</th>
                                <th style={th}>Operation</th>
                                <th style={th}>Output Planks</th>
                                <th style={{ ...th, textAlign: 'right' }}>Qty (pcs)</th>
                                <th style={{ ...th, textAlign: 'right' }}>Qty (CFT)</th>
                                <th style={th}>Tag</th>
                                <th style={{ ...th, textAlign: 'right' }}>Kerf (CFT)</th>
                                <th style={{ ...th, textAlign: 'right' }}>Size Waste (CFT)</th>
                              </tr>
                            </thead>
                            <tbody>
                              {fallbackSteps.map((step: any, sIdx: number) => {
                                const isLast = sIdx === fallbackSteps.length - 1;
                                return (
                                  <tr key={sIdx} style={{ borderBottom: '1px solid #f3f4f6', background: isLast ? '#f0fdf4' : undefined }}>
                                    <td style={td}>{step.sequence}</td>
                                    <td style={td}>
                                      <span style={{ fontSize: 11, padding: '2px 7px', borderRadius: 8, background: `${opColor(step.operation)}20`, color: opColor(step.operation), fontWeight: 700 }}>{step.operation}</span>
                                    </td>
                                    {isLast && pieces.length > 0 ? (
                                      <>
                                        <td style={td}>
                                          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                                            {pieces.map((p: any, pi: number) => (
                                              <span key={pi} style={{ fontFamily: 'monospace', fontSize: 11 }}>{p.length_mm}×{p.width_mm}×{p.thickness_mm}mm{p.heat_treatment_required ? ' 🔥' : ''}</span>
                                            ))}
                                          </div>
                                        </td>
                                        <td style={{ ...td, textAlign: 'right' }}>
                                          {pieces.map((p: any, pi: number) => <div key={pi}>{p.qty}</div>)}
                                        </td>
                                        <td style={{ ...td, textAlign: 'right' }}>
                                          {pieces.map((p: any, pi: number) => <div key={pi}>{(p.volume_cft || 0).toFixed(2)}</div>)}
                                        </td>
                                        <td style={td}>
                                          {pieces.map((p: any, pi: number) => {
                                            const cls = p.classification || 'BOM_SIZE';
                                            const icon = cls === 'BOM_SIZE' ? '🟢' : cls === 'MATERIAL' ? '🟡' : '🔴';
                                            const bg = cls === 'BOM_SIZE' ? '#dcfce7' : cls === 'MATERIAL' ? '#fef9c3' : '#fee2e2';
                                            const clr = cls === 'BOM_SIZE' ? '#15803d' : cls === 'MATERIAL' ? '#92400e' : '#dc2626';
                                            return <div key={pi}><span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 6, background: bg, color: clr, fontWeight: 600 }}>{icon} {cls}</span></div>;
                                          })}
                                        </td>
                                      </>
                                    ) : (
                                      <>
                                        <td style={{ ...td, color: '#9ca3af', fontSize: 11 }}>Intermediate — feeds next step</td>
                                        <td style={{ ...td, textAlign: 'right', color: '#9ca3af' }}>—</td>
                                        <td style={{ ...td, textAlign: 'right', color: '#9ca3af' }}>—</td>
                                        <td style={{ ...td, color: '#9ca3af' }}>—</td>
                                      </>
                                    )}
                                    <td style={{ ...td, textAlign: 'right', color: '#d97706', fontWeight: 600 }}>{(step.kerf_loss_cft || 0).toFixed(3)}</td>
                                    <td style={{ ...td, textAlign: 'right', color: '#dc2626', fontWeight: 600 }}>{(step.size_waste_cft || 0).toFixed(3)}</td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        )}
                      </div>
                    );
                  })}
                  {/* Consolidated totals */}
                  <div style={{ background: '#f9fafb', border: '1px solid #e5e7eb', borderRadius: 6, padding: '10px 14px', display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 10, marginTop: 8 }}>
                    <div style={{ textAlign: 'center' }}>
                      <div style={{ fontSize: 16, fontWeight: 800, color: '#374151' }}>{scenario.processing_plan.length}</div>
                      <div style={{ fontSize: 10, color: '#6b7280' }}>Input Lots</div>
                    </div>
                    <div style={{ textAlign: 'center' }}>
                      <div style={{ fontSize: 16, fontWeight: 800, color: '#374151' }}>{scenario.processing_plan.reduce((s: number, l: any) => s + (l.qty_cft_to_pick || 0), 0).toFixed(2)} CFT</div>
                      <div style={{ fontSize: 10, color: '#6b7280' }}>Total Input</div>
                    </div>
                    <div style={{ textAlign: 'center' }}>
                      <div style={{ fontSize: 16, fontWeight: 800, color: '#16a34a' }}>
                        {scenario.processing_plan.reduce((s: number, l: any) => s + (l.output_pieces || []).reduce((a: number, p: any) => a + (p.qty || 0), 0), 0)} pcs / {scenario.processing_plan.reduce((s: number, l: any) => s + (l.useful_cft || 0), 0).toFixed(2)} CFT
                      </div>
                      <div style={{ fontSize: 10, color: '#6b7280' }}>🟢 BOM Output</div>
                    </div>
                    <div style={{ textAlign: 'center' }}>
                      <div style={{ fontSize: 16, fontWeight: 800, color: '#d97706' }}>{scenario.processing_plan.reduce((s: number, l: any) => s + (l.kerf_waste_cft || 0), 0).toFixed(2)} CFT</div>
                      <div style={{ fontSize: 10, color: '#6b7280' }}>Kerf Waste</div>
                    </div>
                    <div style={{ textAlign: 'center' }}>
                      <div style={{ fontSize: 16, fontWeight: 800, color: '#dc2626' }}>{scenario.processing_plan.reduce((s: number, l: any) => s + (l.size_waste_cft || 0), 0).toFixed(2)} CFT</div>
                      <div style={{ fontSize: 10, color: '#6b7280' }}>Size Waste</div>
                    </div>
                  </div>
                </div>
              )}

              {/* Demand coverage */}
              <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 8, padding: 16 }}>
                <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 10 }}>Demand Coverage</div>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead><tr>
                    <th style={th}>Piece</th><th style={th}>Required</th><th style={th}>Covered</th><th style={th}>Remaining</th>
                  </tr></thead>
                  <tbody>
                    {data.bom_targets?.map((t: any) => {
                      const covered = scenario.demand_coverage?.covered?.[t.piece_key] || 0;
                      const remaining = scenario.demand_coverage?.remaining?.[t.piece_key] || 0;
                      const pct = t.total_qty > 0 ? Math.round(covered / t.total_qty * 100) : 100;
                      return (
                        <tr key={t.piece_key}>
                          <td style={{ ...td, fontSize: 11, fontFamily: 'monospace' }}>{t.piece_key}</td>
                          <td style={td}>{t.total_qty}</td>
                          <td style={td}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <div style={{ flex: 1, height: 6, background: '#e5e7eb', borderRadius: 3 }}>
                                <div style={{ width: `${pct}%`, height: '100%', background: pct === 100 ? '#16a34a' : '#d97706', borderRadius: 3 }} />
                              </div>
                              <span style={{ fontSize: 11, color: pct === 100 ? '#16a34a' : '#d97706', fontWeight: 600 }}>{covered} ({pct}%)</span>
                            </div>
                          </td>
                          <td style={{ ...td, color: remaining > 0 ? '#dc2626' : '#16a34a', fontWeight: remaining > 0 ? 600 : 400 }}>
                            {remaining > 0 ? `${remaining} — procurement needed` : '✓ Covered'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Procurement needed */}
              {scenario.procurement_needed?.length > 0 && (
                <div style={{ background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 8, padding: 16 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: '#92400e', marginBottom: 10 }}>⚠ Procurement Required</div>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead><tr><th style={th}>Material</th><th style={th}>Qty (pieces)</th><th style={th}>Approx CFT</th><th style={th}>Reason</th></tr></thead>
                    <tbody>
                      {scenario.procurement_needed.map((p: any, i: number) => (
                        <tr key={i}>
                          <td style={{ ...td, fontWeight: 600 }}>{p.material_name}</td>
                          <td style={td}>{p.qty_pieces}</td>
                          <td style={{ ...td, color: '#dc2626', fontWeight: 600 }}>{p.approx_cft}</td>
                          <td style={{ ...td, color: '#6b7280' }}>{p.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {showManualModal && (
        <ManualPlanModal
          onClose={() => { setShowManualModal(false); setManualPrefill(null); }}
          onCreated={() => { setShowManualModal(false); setManualPrefill(null); }}
          prefill={manualPrefill || undefined}
        />
      )}
    </div>
  );
}


// ── Main page ──────────────────────────────────────────────────────────────

export function ProductionPlanPage() {
  const [plan, setPlan] = useState<Plan | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState<'orders' | 'calendar' | 'cutting' | 'conversion'>('orders');
  const [error, setError] = useState('');
  const [lastRefreshReason, setLastRefreshReason] = useState('');
  const [showAddOrder, setShowAddOrder] = useState(false);
  const [convOrders, setConvOrders] = useState<any[]>([]);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [p, co] = await Promise.all([
        productionApi.getPlan(),
        conversionApi.list().catch(() => []),
      ]);
      setPlan(p);
      setConvOrders(co);
    }
    catch (e: any) { setError(e?.response?.data?.detail || 'Failed to load plan'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  useWebSocketEvent('plan_refresh', useCallback((data: any) => {
    const reasonMap: Record<string, string> = {
      inventory_imported: 'New stock imported',
      seasoning_batch_added: 'Seasoning batch added',
      seasoning_completed: 'Seasoning completed',
      tally_synced: 'Tally sync updated stock',
      new_order_created: 'New order entered pipeline',
      order_status_changed: 'Order status changed',
      priority_changed: 'Order priority changed',
    };
    setLastRefreshReason(reasonMap[data.reason] || 'Plan updated');
    load();
  }, [load]));

  const tabStyle = (active: boolean): React.CSSProperties => ({
    padding: '8px 18px', fontSize: 13, fontWeight: active ? 700 : 400,
    color: active ? '#1d4ed8' : '#6b7280', background: 'transparent',
    border: 'none', borderBottom: active ? '2px solid #1d4ed8' : '2px solid transparent',
    cursor: 'pointer',
  });

  return (
    <div style={{ padding: 24 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <div>
          <div style={{ fontSize: 18, fontWeight: 700 }}>Production Plan</div>
          {lastRefreshReason && <div style={{ fontSize: 12, color: '#16a34a', marginTop: 2 }}>↻ {lastRefreshReason}</div>}
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {tab === 'orders' && (
            <button onClick={() => setShowAddOrder(true)}
              style={{ padding: '7px 16px', fontSize: 13, background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontWeight: 600 }}>
              + New Order
            </button>
          )}
          {tab === 'conversion' && (
            <button onClick={() => setTab('cutting')}
              style={{ padding: '7px 16px', fontSize: 13, background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontWeight: 600 }}>
              + New Conversion Order
            </button>
          )}
        </div>
      </div>

      {error && <div style={{ color: '#dc2626', fontSize: 13, marginBottom: 12 }}>{error}</div>}

      {/* Tabs */}
      <div style={{ display: 'flex', borderBottom: '1px solid #e5e7eb', marginBottom: 20 }}>
        <button style={tabStyle(tab === 'orders')} onClick={() => setTab('orders')}>Customer Orders</button>
        <button style={tabStyle(tab === 'conversion')} onClick={() => setTab('conversion')}>Conversion Orders</button>
        <button style={tabStyle(tab === 'calendar')} onClick={() => setTab('calendar')}>Day-wise Calendar</button>
        <button style={tabStyle(tab === 'cutting')} onClick={() => setTab('cutting')}>Holistic Cutting Plan</button>
      </div>

      {loading && tab !== 'cutting' && tab !== 'conversion' && <div style={{ color: '#9ca3af', fontSize: 13 }}>Loading plan…</div>}

      {plan && tab === 'orders' && (
        <>
          <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: 8, padding: '10px 16px', marginBottom: 16, fontSize: 12, color: '#1d4ed8' }}>
            ℹ Customer orders involve only <span style={{ fontWeight: 700 }}>Nailing</span> and <span style={{ fontWeight: 700 }}>Heat Stamping</span> operations. All cutting, planing, and other material conversion operations are managed under the <button onClick={() => setTab('conversion')} style={{ background: 'none', border: 'none', color: '#1d4ed8', fontWeight: 700, cursor: 'pointer', textDecoration: 'underline', fontSize: 12, padding: 0 }}>Conversion Orders</button> tab.
          </div>
          <Legend />
          {plan.orders.length === 0 && <p style={{ color: '#9ca3af', fontSize: 13 }}>No active orders in the plan.</p>}
          {plan.orders.length > 0 && (() => {
            const { min: minDate, max: maxDate } = dateRange(plan.orders);
            const totalDays = Math.max(daysBetween(minDate, maxDate), 1);
            const handlePriority = async (id: string, p: number) => {
              setSaving(true);
              try { await ordersApi.updateOrderPriority(id, p); load(); }
              finally { setSaving(false); }
            };
            return plan.orders.map((o: any) => (
              <OrderCard key={o.order_id} order={o} minDate={minDate} totalDays={totalDays} onPriorityChange={handlePriority} saving={saving} convOrders={convOrders} onViewConversion={() => setTab('conversion')} />
            ));
          })()}
        </>
      )}

      {plan && tab === 'calendar' && (
        <DayCalendarTab calendar={plan.day_calendar} />
      )}

      {tab === 'cutting' && (
        <HolisticCuttingTab />
      )}

      {tab === 'conversion' && (
        <ConversionOrdersTab />
      )}

      {showAddOrder && (
        <AddOrderModal
          onClose={() => setShowAddOrder(false)}
          onSaved={() => { setLastRefreshReason('New order added'); load(); }}
        />
      )}
    </div>
  );
}
