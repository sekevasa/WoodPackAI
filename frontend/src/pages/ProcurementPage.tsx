/**
 * Procurement Page
 * - Shows current material shortfalls
 * - Runs procurement agent to get supplier recommendations
 * - Allows creating POs from recommendations
 * - Lists all POs with status management
 */
import React, { useCallback, useEffect, useState } from 'react';
import { procurementApi } from '../api/client';

const PO_STATUS_COLORS: Record<string, string> = {
  DRAFT: '#6b7280',
  PENDING_APPROVAL: '#d97706',
  SENT: '#2563eb',
  ACKNOWLEDGED: '#7c3aed',
  DELIVERED: '#16a34a',
  CANCELLED: '#dc2626',
};

const fmt = (n: number, d = 2) => n.toLocaleString('en-IN', { maximumFractionDigits: d });
const fmtInr = (n: number) => '₹' + fmt(n, 0);

// ── Shortfalls tab ─────────────────────────────────────────────────────────

function ShortfallsTab() {
  const [shortfalls, setShortfalls] = useState<any[]>([]);
  const [recommendations, setRecommendations] = useState<any[]>([]);
  const [running, setRunning] = useState(false);
  const [creating, setCreating] = useState<string | null>(null);
  const [msg, setMsg] = useState('');

  const loadShortfalls = useCallback(async () => {
    const d = await procurementApi.getShortfalls();
    setShortfalls(d.shortfalls);
  }, []);

  useEffect(() => { loadShortfalls(); }, [loadShortfalls]);

  const runAgent = async () => {
    setRunning(true);
    setMsg('');
    try {
      const d = await procurementApi.run();
      setRecommendations(d.recommendations);
      setMsg(d.message || `Found ${d.shortfall_count} shortfalls with recommendations.`);
    } catch {
      setMsg('Failed to run procurement agent.');
    } finally {
      setRunning(false);
    }
  };

  const createPO = async (rec: any) => {
    if (!rec.supplier_id || !rec.material_id) return;
    setCreating(rec.material_name);
    try {
      const result = await procurementApi.createPO({
        supplier_id: rec.supplier_id,
        items: [{
          material_id: rec.material_id,
          quantity: rec.recommended_qty,
          unit: rec.unit,
          unit_price: rec.unit_price,
        }],
        expected_delivery_date: rec.expected_delivery,
      });
      setMsg(`PO ${result.po_number} created for ${rec.material_name}`);
      setRecommendations((prev) => prev.filter((r) => r.material_name !== rec.material_name));
      loadShortfalls();
    } catch {
      setMsg('Failed to create PO.');
    } finally {
      setCreating(null);
    }
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <div style={{ fontSize: 13, color: '#6b7280' }}>
          {shortfalls.length === 0 ? 'No shortfalls — all active orders are covered.' : `${shortfalls.length} material shortfall(s) detected`}
        </div>
        <button onClick={runAgent} disabled={running}
          style={{ padding: '8px 18px', background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 6, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
          {running ? 'Running...' : '⚡ Run Procurement Agent'}
        </button>
      </div>

      {msg && (
        <div style={{ padding: '10px 14px', background: msg.includes('Failed') ? '#fef2f2' : '#f0fdf4', border: `1px solid ${msg.includes('Failed') ? '#fca5a5' : '#bbf7d0'}`, borderRadius: 6, fontSize: 13, marginBottom: 16, color: msg.includes('Failed') ? '#dc2626' : '#16a34a' }}>
          {msg}
        </div>
      )}

      {/* Current shortfalls */}
      {shortfalls.length > 0 && (
        <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 8, overflow: 'hidden', marginBottom: 20 }}>
          <div style={{ padding: '12px 16px', background: '#fef2f2', borderBottom: '1px solid #fca5a5', fontSize: 13, fontWeight: 600, color: '#dc2626' }}>
            Current Shortfalls
          </div>
          <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ background: '#f9fafb', color: '#6b7280' }}>
                <th style={{ textAlign: 'left', padding: '8px 12px' }}>Material</th>
                <th style={{ textAlign: 'right', padding: '8px 12px' }}>Demand</th>
                <th style={{ textAlign: 'right', padding: '8px 12px' }}>Available</th>
                <th style={{ textAlign: 'right', padding: '8px 12px', color: '#dc2626' }}>Shortfall</th>
                <th style={{ textAlign: 'left', padding: '8px 12px' }}>Unit</th>
              </tr>
            </thead>
            <tbody>
              {shortfalls.map((s: any) => (
                <tr key={s.material_name} style={{ borderTop: '1px solid #f3f4f6' }}>
                  <td style={{ padding: '8px 12px', fontWeight: 600 }}>{s.material_name}</td>
                  <td style={{ textAlign: 'right', padding: '8px 12px' }}>{fmt(s.demand_cft, 3)}</td>
                  <td style={{ textAlign: 'right', padding: '8px 12px', color: '#16a34a' }}>{fmt(s.available_cft, 3)}</td>
                  <td style={{ textAlign: 'right', padding: '8px 12px', fontWeight: 700, color: '#dc2626' }}>{fmt(s.shortfall_qty, 3)}</td>
                  <td style={{ padding: '8px 12px', color: '#6b7280' }}>{s.unit}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Recommendations */}
      {recommendations.length > 0 && (
        <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 8, overflow: 'hidden' }}>
          <div style={{ padding: '12px 16px', background: '#eff6ff', borderBottom: '1px solid #bfdbfe', fontSize: 13, fontWeight: 600, color: '#1d4ed8' }}>
            Agent Recommendations — Review & Create POs
          </div>
          {recommendations.map((rec: any) => (
            <div key={rec.material_name} style={{ padding: 16, borderBottom: '1px solid #f3f4f6' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>{rec.material_name}</div>
                  {rec.supplier_name ? (
                    <div style={{ fontSize: 12, color: '#6b7280', marginTop: 4 }}>
                      Supplier: <span style={{ fontWeight: 600, color: '#374151' }}>{rec.supplier_name}</span>
                      {rec.is_preferred_supplier && <span style={{ marginLeft: 6, fontSize: 10, background: '#dcfce7', color: '#16a34a', padding: '1px 6px', borderRadius: 8, fontWeight: 600 }}>PREFERRED</span>}
                    </div>
                  ) : (
                    <div style={{ fontSize: 12, color: '#dc2626', marginTop: 4 }}>{rec.note}</div>
                  )}
                  <div style={{ display: 'flex', gap: 16, marginTop: 8, fontSize: 12, color: '#6b7280' }}>
                    <span>Qty: <strong style={{ color: '#111' }}>{fmt(rec.recommended_qty, 3)} {rec.unit}</strong></span>
                    {rec.unit_price && <span>Rate: <strong style={{ color: '#111' }}>{fmtInr(rec.unit_price)}/{rec.unit}</strong></span>}
                    {rec.total_price && <span>Total: <strong style={{ color: '#2563eb' }}>{fmtInr(rec.total_price)}</strong></span>}
                    {rec.lead_time_days && <span>Lead time: <strong style={{ color: '#111' }}>{rec.lead_time_days}d</strong></span>}
                    {rec.expected_delivery && <span>Expected: <strong style={{ color: '#111' }}>{rec.expected_delivery}</strong></span>}
                  </div>
                </div>
                {rec.supplier_id && (
                  <button
                    onClick={() => createPO(rec)}
                    disabled={creating === rec.material_name}
                    style={{ padding: '8px 16px', background: '#16a34a', color: '#fff', border: 'none', borderRadius: 6, fontSize: 12, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' }}>
                    {creating === rec.material_name ? 'Creating...' : '+ Create PO'}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── PO List tab ────────────────────────────────────────────────────────────

function POListTab() {
  const [pos, setPos] = useState<any[]>([]);
  const [filter, setFilter] = useState('');
  const [updating, setUpdating] = useState<string | null>(null);

  const load = useCallback(async () => {
    const d = await procurementApi.listPOs();
    setPos(d);
  }, []);

  useEffect(() => { load(); }, [load]);

  const updateStatus = async (poId: string, status: string) => {
    setUpdating(poId);
    try {
      await procurementApi.updatePOStatus(poId, status);
      load();
    } finally {
      setUpdating(null);
    }
  };

  const filtered = filter ? pos.filter((p) => p.status === filter) : pos;
  const statuses = ['DRAFT', 'PENDING_APPROVAL', 'SENT', 'ACKNOWLEDGED', 'DELIVERED', 'CANCELLED'];

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
        <button onClick={() => setFilter('')}
          style={{ padding: '5px 12px', fontSize: 12, borderRadius: 16, border: '1px solid #d1d5db', background: !filter ? '#1d4ed8' : '#fff', color: !filter ? '#fff' : '#374151', cursor: 'pointer' }}>
          All ({pos.length})
        </button>
        {statuses.map((s) => {
          const count = pos.filter((p) => p.status === s).length;
          if (!count) return null;
          return (
            <button key={s} onClick={() => setFilter(s)}
              style={{ padding: '5px 12px', fontSize: 12, borderRadius: 16, border: '1px solid #d1d5db', background: filter === s ? PO_STATUS_COLORS[s] : '#fff', color: filter === s ? '#fff' : '#374151', cursor: 'pointer' }}>
              {s} ({count})
            </button>
          );
        })}
      </div>

      {filtered.length === 0 ? (
        <p style={{ color: '#9ca3af', fontSize: 13 }}>No purchase orders found.</p>
      ) : (
        filtered.map((po: any) => (
          <div key={po.id} style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 8, padding: 16, marginBottom: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: 14 }}>{po.po_number}</div>
                <div style={{ fontSize: 12, color: '#6b7280', marginTop: 2 }}>
                  {po.supplier} {po.supplier_email && <span>· {po.supplier_email}</span>}
                </div>
                <div style={{ fontSize: 12, color: '#6b7280', marginTop: 2 }}>
                  Created: {po.created_at?.slice(0, 10)}
                  {po.expected_delivery_date && <span> · Expected: {po.expected_delivery_date}</span>}
                  {po.actual_delivery_date && <span> · Delivered: {po.actual_delivery_date}</span>}
                </div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <span style={{
                  fontSize: 11, padding: '3px 10px', borderRadius: 10, fontWeight: 600,
                  background: (PO_STATUS_COLORS[po.status] || '#6b7280') + '22',
                  color: PO_STATUS_COLORS[po.status] || '#6b7280',
                }}>
                  {po.status}
                </span>
                <div style={{ fontSize: 14, fontWeight: 700, color: '#111', marginTop: 4 }}>{fmtInr(po.total_amount || 0)}</div>
              </div>
            </div>

            {/* Items */}
            <div style={{ marginTop: 10, padding: '8px 12px', background: '#f9fafb', borderRadius: 6 }}>
              {po.items.map((item: any, i: number) => (
                <div key={i} style={{ fontSize: 12, color: '#374151', padding: '2px 0' }}>
                  {item.material}: {fmt(item.quantity, 3)} {item.unit} @ {fmtInr(item.unit_price)}/{item.unit} = {fmtInr(item.line_total)}
                </div>
              ))}
            </div>

            {/* Status actions */}
            {po.status !== 'DELIVERED' && po.status !== 'CANCELLED' && (
              <div style={{ marginTop: 10, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {po.status === 'DRAFT' && (
                  <button onClick={() => updateStatus(po.id, 'SENT')} disabled={updating === po.id}
                    style={actionBtn('#2563eb')}>Mark as Sent</button>
                )}
                {po.status === 'SENT' && (
                  <button onClick={() => updateStatus(po.id, 'ACKNOWLEDGED')} disabled={updating === po.id}
                    style={actionBtn('#7c3aed')}>Mark Acknowledged</button>
                )}
                {po.status === 'ACKNOWLEDGED' && (
                  <button onClick={() => updateStatus(po.id, 'DELIVERED')} disabled={updating === po.id}
                    style={actionBtn('#16a34a')}>Mark Delivered</button>
                )}
                <button onClick={() => updateStatus(po.id, 'CANCELLED')} disabled={updating === po.id}
                  style={actionBtn('#dc2626', true)}>Cancel</button>
              </div>
            )}
          </div>
        ))
      )}
    </div>
  );
}

function actionBtn(color: string, outline = false): React.CSSProperties {
  return {
    padding: '5px 12px', fontSize: 11, fontWeight: 600, borderRadius: 5, cursor: 'pointer',
    background: outline ? '#fff' : color, color: outline ? color : '#fff',
    border: `1px solid ${color}`,
  };
}

// ── Main page ──────────────────────────────────────────────────────────────

export function ProcurementPage() {
  const [tab, setTab] = useState<'shortfalls' | 'pos'>('shortfalls');

  const tabStyle = (active: boolean): React.CSSProperties => ({
    padding: '8px 18px', fontSize: 13,
    fontWeight: active ? 700 : 400,
    color: active ? '#1d4ed8' : '#6b7280',
    borderBottom: active ? '2px solid #1d4ed8' : '2px solid transparent',
    background: 'none', border: 'none', cursor: 'pointer',
  });

  return (
    <div style={{ padding: 24 }}>
      <h1 style={{ margin: '0 0 20px', fontSize: 22, fontWeight: 700 }}>Procurement</h1>

      <div style={{ display: 'flex', borderBottom: '1px solid #e5e7eb', marginBottom: 20 }}>
        <button style={tabStyle(tab === 'shortfalls')} onClick={() => setTab('shortfalls')}>Shortfalls & Agent</button>
        <button style={tabStyle(tab === 'pos')} onClick={() => setTab('pos')}>Purchase Orders</button>
      </div>

      {tab === 'shortfalls' && <ShortfallsTab />}
      {tab === 'pos' && <POListTab />}
    </div>
  );
}
