import React, { useEffect, useState, useCallback } from 'react';
import { metricsApi, mastersApi } from '../api/client';

// ── Shared helpers ─────────────────────────────────────────────────────────

function KpiCard({ label, value, sub, color = '#374151' }: { label: string; value: string | number; sub?: string; color?: string }) {
  return (
    <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 8, padding: '14px 18px', flex: 1, minWidth: 130 }}>
      <div style={{ fontSize: 11, color: '#6b7280', marginBottom: 4 }}>{label}</div>
      <div style={{ fontSize: 24, fontWeight: 700, color }}>{value}</div>
      {sub && <div style={{ fontSize: 11, color: '#9ca3af', marginTop: 2 }}>{sub}</div>}
    </div>
  );
}

function MiniBar({ value, max, color }: { value: number; max: number; color: string }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div style={{ background: '#f3f4f6', borderRadius: 3, height: 8, width: '100%', overflow: 'hidden' }}>
      <div style={{ width: `${pct}%`, height: '100%', background: color, borderRadius: 3, transition: 'width 0.3s' }} />
    </div>
  );
}

function MonthChart({ data, valueKey, label, color }: { data: any[]; valueKey: string; label: string; color: string }) {
  if (!data.length) return null;
  const max = Math.max(...data.map((d) => d[valueKey] || 0), 1);
  return (
    <div>
      <div style={{ fontSize: 12, fontWeight: 600, color: '#374151', marginBottom: 8 }}>{label}</div>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 4, height: 60 }}>
        {data.map((d) => {
          const h = max > 0 ? Math.max(4, ((d[valueKey] || 0) / max) * 56) : 4;
          return (
            <div key={d.month} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
              <div title={`${d.month}: ${d[valueKey]}`} style={{ width: '100%', height: h, background: color, borderRadius: '2px 2px 0 0', cursor: 'default' }} />
              <div style={{ fontSize: 9, color: '#9ca3af', transform: 'rotate(-45deg)', transformOrigin: 'top left', whiteSpace: 'nowrap', marginTop: 4 }}>
                {d.month.slice(5)}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const fmt = (n: number, decimals = 0) =>
  n.toLocaleString('en-IN', { maximumFractionDigits: decimals });

const fmtInr = (n: number) =>
  '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: 0 });

// ── Sales Tab ──────────────────────────────────────────────────────────────

function SalesTab({ months }: { months: number }) {
  const [data, setData] = useState<any>(null);
  const load = useCallback(async () => {
    const d = await metricsApi.getSales(months);
    setData(d);
  }, [months]);
  useEffect(() => { load(); }, [load]);

  if (!data) return <p style={{ color: '#9ca3af', fontSize: 13 }}>Loading...</p>;
  const k = data.kpis;

  return (
    <div>
      {/* KPI row */}
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 20 }}>
        <KpiCard label="Total Revenue" value={fmtInr(k.total_revenue_inr)} color="#16a34a" />
        <KpiCard label="Pipeline Value" value={fmtInr(k.pipeline_value_inr)} color="#2563eb" />
        <KpiCard label="Avg Order Value" value={fmtInr(k.avg_order_value_inr)} />
        <KpiCard label="Conversion Rate" value={`${k.conversion_rate_pct}%`} color={k.conversion_rate_pct >= 50 ? '#16a34a' : '#d97706'} />
        <KpiCard label="Avg Lead Time" value={k.avg_lead_time_days ? `${k.avg_lead_time_days}d` : '—'} />
        <KpiCard label="Delivered Orders" value={k.total_delivered} color="#16a34a" />
      </div>

      {/* Status funnel */}
      <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 8, padding: 16, marginBottom: 16 }}>
        <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 12 }}>Order Funnel</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {Object.entries(data.status_breakdown).map(([status, count]: [string, any]) => {
            const colors: Record<string, string> = {
              INQUIRY: '#6b7280', QUOTED: '#d97706', NEGOTIATION: '#7c3aed',
              CONFIRMED: '#2563eb', IN_PRODUCTION: '#0891b2', DELIVERED: '#16a34a', CANCELLED: '#dc2626',
            };
            return (
              <div key={status} style={{ textAlign: 'center', flex: 1, minWidth: 80 }}>
                <div style={{ fontSize: 20, fontWeight: 700, color: colors[status] || '#374151' }}>{count}</div>
                <div style={{ fontSize: 10, color: '#6b7280' }}>{status}</div>
              </div>
            );
          })}
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 16 }}>
        {/* Monthly revenue chart */}
        <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 8, padding: 16 }}>
          <MonthChart data={data.monthly_trend} valueKey="revenue" label="Monthly Revenue (₹)" color="#16a34a" />
        </div>
        {/* Monthly confirmed */}
        <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 8, padding: 16 }}>
          <MonthChart data={data.monthly_trend} valueKey="confirmed" label="Orders Confirmed" color="#2563eb" />
        </div>
      </div>

      {/* Top customers */}
      {data.top_customers.length > 0 && (
        <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 8, padding: 16 }}>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 10 }}>Top Customers by Revenue</div>
          {data.top_customers.map((c: any, i: number) => (
            <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '6px 0', borderBottom: '1px solid #f3f4f6' }}>
              <span style={{ fontSize: 12, color: '#9ca3af', width: 16 }}>#{i + 1}</span>
              <span style={{ flex: 1, fontSize: 13, fontWeight: 600 }}>{c.customer}</span>
              <span style={{ fontSize: 12, color: '#6b7280' }}>{c.orders} orders</span>
              <span style={{ fontSize: 13, fontWeight: 700, color: '#16a34a' }}>{fmtInr(c.revenue)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Production Tab ─────────────────────────────────────────────────────────

function ProductionTab({ months }: { months: number }) {
  const [data, setData] = useState<any>(null);
  const load = useCallback(async () => {
    const d = await metricsApi.getProduction(months);
    setData(d);
  }, [months]);
  useEffect(() => { load(); }, [load]);

  if (!data) return <p style={{ color: '#9ca3af', fontSize: 13 }}>Loading...</p>;
  const k = data.kpis;

  return (
    <div>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 20 }}>
        <KpiCard label="Jobs Completed" value={k.completed_jobs} color="#16a34a" />
        <KpiCard label="Units Produced" value={fmt(k.total_units_produced)} color="#2563eb" />
        <KpiCard label="On-Time Delivery" value={k.on_time_delivery_pct != null ? `${k.on_time_delivery_pct}%` : '—'} color={k.on_time_delivery_pct >= 80 ? '#16a34a' : '#dc2626'} />
        <KpiCard label="Avg Cycle Time" value={k.avg_cycle_time_days != null ? `${k.avg_cycle_time_days}d` : '—'} />
        <KpiCard label="Schedule Variance" value={k.avg_schedule_variance_days != null ? `${k.avg_schedule_variance_days > 0 ? '+' : ''}${k.avg_schedule_variance_days}d` : '—'} color={k.avg_schedule_variance_days > 0 ? '#dc2626' : '#16a34a'} sub="avg days late/early" />
        <KpiCard label="Labour Efficiency" value={k.labour_efficiency_pct != null ? `${k.labour_efficiency_pct}%` : '—'} color={k.labour_efficiency_pct >= 90 ? '#16a34a' : '#d97706'} sub="planned/actual hrs" />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 16 }}>
        <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 8, padding: 16 }}>
          <MonthChart data={data.monthly_throughput} valueKey="jobs_completed" label="Monthly Jobs Completed" color="#2563eb" />
        </div>
        <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 8, padding: 16 }}>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 10 }}>Job Status Breakdown</div>
          {Object.entries(data.status_breakdown).map(([status, count]: [string, any]) => {
            const colors: Record<string, string> = {
              PLANNED: '#6b7280', MATERIAL_READY: '#d97706', IN_PROGRESS: '#2563eb',
              SEASONING: '#f59e0b', COMPLETED: '#16a34a', ON_HOLD: '#dc2626',
            };
            const max = Math.max(...Object.values(data.status_breakdown) as number[], 1);
            return (
              <div key={status} style={{ marginBottom: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 3 }}>
                  <span style={{ color: colors[status] || '#374151' }}>{status}</span>
                  <span style={{ fontWeight: 600 }}>{count}</span>
                </div>
                <MiniBar value={count} max={max} color={colors[status] || '#6b7280'} />
              </div>
            );
          })}
        </div>
      </div>

      <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 8, padding: 16 }}>
        <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 10 }}>Hours Summary</div>
        <div style={{ display: 'flex', gap: 24, fontSize: 13 }}>
          <div><span style={{ color: '#6b7280' }}>Planned: </span><span style={{ fontWeight: 700 }}>{fmt(k.total_planned_hours, 1)}h</span></div>
          <div><span style={{ color: '#6b7280' }}>Actual: </span><span style={{ fontWeight: 700 }}>{fmt(k.total_actual_hours, 1)}h</span></div>
          <div><span style={{ color: '#6b7280' }}>Variance: </span>
            <span style={{ fontWeight: 700, color: k.total_actual_hours > k.total_planned_hours ? '#dc2626' : '#16a34a' }}>
              {fmt(k.total_actual_hours - k.total_planned_hours, 1)}h
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Wastage Tab ────────────────────────────────────────────────────────────

function WastageTab({ months }: { months: number }) {
  const [data, setData] = useState<any>(null);
  const [materials, setMaterials] = useState<any[]>([]);
  const [form, setForm] = useState({ material_id: '', wastage_type: 'SAWDUST', quantity_cft: '', log_date: '', notes: '' });
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    const [d, mats] = await Promise.all([metricsApi.getWastage(months), mastersApi.getMaterials()]);
    setData(d);
    setMaterials(mats);
  }, [months]);
  useEffect(() => { load(); }, [load]);

  const handleLog = async () => {
    if (!form.material_id || !form.quantity_cft) return;
    setSaving(true);
    setMsg('');
    try {
      await metricsApi.logWastage({
        material_id: form.material_id,
        wastage_type: form.wastage_type,
        quantity_cft: parseFloat(form.quantity_cft),
        log_date: form.log_date || undefined,
        notes: form.notes || undefined,
      });
      setMsg('Logged successfully');
      setForm({ material_id: '', wastage_type: 'SAWDUST', quantity_cft: '', log_date: '', notes: '' });
      load();
    } catch {
      setMsg('Failed to log wastage');
    } finally {
      setSaving(false);
    }
  };

  const TYPE_COLORS: Record<string, string> = { SAWDUST: '#d97706', END_BITS: '#7c3aed', DEFECT: '#dc2626', OTHER: '#6b7280' };

  return (
    <div>
      {/* Log form */}
      <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 8, padding: 16, marginBottom: 16 }}>
        <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 12 }}>Log Wastage</div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div>
            <div style={{ fontSize: 11, color: '#6b7280', marginBottom: 3 }}>Material</div>
            <select value={form.material_id} onChange={(e) => setForm((f) => ({ ...f, material_id: e.target.value }))}
              style={{ padding: '6px 8px', fontSize: 12, border: '1px solid #d1d5db', borderRadius: 4, minWidth: 160 }}>
              <option value="">Select material</option>
              {materials.map((m: any) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </div>
          <div>
            <div style={{ fontSize: 11, color: '#6b7280', marginBottom: 3 }}>Type</div>
            <select value={form.wastage_type} onChange={(e) => setForm((f) => ({ ...f, wastage_type: e.target.value }))}
              style={{ padding: '6px 8px', fontSize: 12, border: '1px solid #d1d5db', borderRadius: 4 }}>
              {['SAWDUST', 'END_BITS', 'DEFECT', 'OTHER'].map((t) => <option key={t}>{t}</option>)}
            </select>
          </div>
          <div>
            <div style={{ fontSize: 11, color: '#6b7280', marginBottom: 3 }}>Quantity (CFT)</div>
            <input type="number" step="0.01" min="0.01" value={form.quantity_cft}
              onChange={(e) => setForm((f) => ({ ...f, quantity_cft: e.target.value }))}
              style={{ padding: '6px 8px', fontSize: 12, border: '1px solid #d1d5db', borderRadius: 4, width: 90 }} />
          </div>
          <div>
            <div style={{ fontSize: 11, color: '#6b7280', marginBottom: 3 }}>Date</div>
            <input type="date" value={form.log_date} onChange={(e) => setForm((f) => ({ ...f, log_date: e.target.value }))}
              style={{ padding: '6px 8px', fontSize: 12, border: '1px solid #d1d5db', borderRadius: 4 }} />
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 11, color: '#6b7280', marginBottom: 3 }}>Notes</div>
            <input type="text" value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder="Optional notes"
              style={{ padding: '6px 8px', fontSize: 12, border: '1px solid #d1d5db', borderRadius: 4, width: '100%' }} />
          </div>
          <button onClick={handleLog} disabled={saving || !form.material_id || !form.quantity_cft}
            style={{ padding: '7px 16px', background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 5, fontSize: 12, cursor: 'pointer', fontWeight: 600 }}>
            {saving ? 'Saving...' : 'Log'}
          </button>
        </div>
        {msg && <div style={{ marginTop: 8, fontSize: 12, color: msg.includes('success') ? '#16a34a' : '#dc2626' }}>{msg}</div>}
      </div>

      {data && (
        <>
          {/* Summary */}
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
            <KpiCard label="Total Wastage" value={`${fmt(data.total_wastage_cft, 2)} CFT`} color="#d97706" />
            {Object.entries(data.by_type).map(([type, cft]: [string, any]) => (
              <KpiCard key={type} label={type} value={`${fmt(cft, 2)} CFT`} color={TYPE_COLORS[type]} />
            ))}
          </div>

          {/* By material */}
          <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 8, padding: 16, marginBottom: 16 }}>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 10 }}>By Material</div>
            <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ color: '#6b7280', borderBottom: '1px solid #e5e7eb' }}>
                  <th style={{ textAlign: 'left', padding: '4px 8px' }}>Material</th>
                  {['SAWDUST', 'END_BITS', 'DEFECT', 'OTHER'].map((t) => (
                    <th key={t} style={{ textAlign: 'right', padding: '4px 8px', color: TYPE_COLORS[t] }}>{t}</th>
                  ))}
                  <th style={{ textAlign: 'right', padding: '4px 8px', fontWeight: 700 }}>Total CFT</th>
                </tr>
              </thead>
              <tbody>
                {data.by_material.filter((m: any) => m.total > 0).map((m: any) => (
                  <tr key={m.material} style={{ borderBottom: '1px solid #f3f4f6' }}>
                    <td style={{ padding: '6px 8px', fontWeight: 600 }}>{m.material}</td>
                    {['SAWDUST', 'END_BITS', 'DEFECT', 'OTHER'].map((t) => (
                      <td key={t} style={{ textAlign: 'right', padding: '6px 8px', color: m[t] > 0 ? TYPE_COLORS[t] : '#d1d5db' }}>
                        {m[t] > 0 ? fmt(m[t], 3) : '—'}
                      </td>
                    ))}
                    <td style={{ textAlign: 'right', padding: '6px 8px', fontWeight: 700 }}>{fmt(m.total, 3)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Monthly trend */}
          <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 8, padding: 16, marginBottom: 16 }}>
            <MonthChart data={data.monthly_trend} valueKey="wastage_cft" label="Monthly Wastage (CFT)" color="#d97706" />
          </div>

          {/* Log table */}
          {data.log.length > 0 && (
            <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 8, padding: 16 }}>
              <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 10 }}>Recent Entries</div>
              <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ color: '#6b7280', borderBottom: '1px solid #e5e7eb' }}>
                    <th style={{ textAlign: 'left', padding: '4px 8px' }}>Date</th>
                    <th style={{ textAlign: 'left', padding: '4px 8px' }}>Material</th>
                    <th style={{ textAlign: 'left', padding: '4px 8px' }}>Type</th>
                    <th style={{ textAlign: 'right', padding: '4px 8px' }}>CFT</th>
                    <th style={{ textAlign: 'left', padding: '4px 8px' }}>Notes</th>
                    <th style={{ textAlign: 'left', padding: '4px 8px' }}>Logged by</th>
                  </tr>
                </thead>
                <tbody>
                  {data.log.slice(0, 50).map((entry: any) => (
                    <tr key={entry.id} style={{ borderBottom: '1px solid #f3f4f6' }}>
                      <td style={{ padding: '5px 8px', color: '#6b7280' }}>{entry.log_date}</td>
                      <td style={{ padding: '5px 8px', fontWeight: 600 }}>{entry.material}</td>
                      <td style={{ padding: '5px 8px' }}>
                        <span style={{ fontSize: 11, padding: '2px 6px', borderRadius: 8, background: TYPE_COLORS[entry.wastage_type] + '22', color: TYPE_COLORS[entry.wastage_type] }}>
                          {entry.wastage_type}
                        </span>
                      </td>
                      <td style={{ padding: '5px 8px', textAlign: 'right', fontWeight: 600 }}>{fmt(entry.quantity_cft, 3)}</td>
                      <td style={{ padding: '5px 8px', color: '#6b7280' }}>{entry.notes || '—'}</td>
                      <td style={{ padding: '5px 8px', color: '#9ca3af' }}>{entry.logged_by || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}

// ── Reconciliation Tab ─────────────────────────────────────────────────────

function ReconciliationTab({ months }: { months: number }) {
  const [data, setData] = useState<any>(null);
  const load = useCallback(async () => {
    const d = await metricsApi.getReconciliation(months);
    setData(d);
  }, [months]);
  useEffect(() => { load(); }, [load]);

  if (!data) return <p style={{ color: '#9ca3af', fontSize: 13 }}>Loading...</p>;
  const s = data.summary;

  return (
    <div>
      {/* Formula banner */}
      <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: 8, padding: '10px 16px', marginBottom: 16, fontSize: 13, color: '#1d4ed8', fontWeight: 600 }}>
        {data.formula}
      </div>

      {/* Summary KPIs */}
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 20 }}>
        <KpiCard label="Purchased" value={`${fmt(s.total_purchased_cft, 2)} CFT`} color="#2563eb" />
        <KpiCard label="Sales Consumed" value={`${fmt(s.total_sales_consumed_cft, 2)} CFT`} color="#16a34a" />
        <KpiCard label="Wastage" value={`${fmt(s.total_wastage_cft, 2)} CFT`} color="#d97706" />
        <KpiCard label="Current Stock" value={`${fmt(s.total_current_stock_cft, 2)} CFT`} color="#7c3aed" />
        <KpiCard
          label="Variance"
          value={`${s.total_variance_cft > 0 ? '+' : ''}${fmt(s.total_variance_cft, 3)} CFT`}
          color={Math.abs(s.total_variance_cft) < 1 ? '#16a34a' : '#dc2626'}
          sub={Math.abs(s.total_variance_cft) < 1 ? 'Balanced' : 'Unaccounted loss'}
        />
        <KpiCard label="Balanced Materials" value={`${s.balanced_materials}/${s.balanced_materials + s.unbalanced_materials}`} color="#16a34a" />
      </div>

      {/* Per-material table */}
      <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 8, overflow: 'hidden' }}>
        <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ background: '#f9fafb', borderBottom: '1px solid #e5e7eb' }}>
              <th style={{ textAlign: 'left', padding: '10px 12px', fontWeight: 600, color: '#374151' }}>Material</th>
              <th style={{ textAlign: 'right', padding: '10px 8px', color: '#2563eb' }}>Purchased</th>
              <th style={{ textAlign: 'right', padding: '10px 8px', color: '#16a34a' }}>Sales</th>
              <th style={{ textAlign: 'right', padding: '10px 8px', color: '#d97706' }}>Wastage</th>
              <th style={{ textAlign: 'right', padding: '10px 8px', color: '#7c3aed' }}>Stock</th>
              <th style={{ textAlign: 'right', padding: '10px 8px', color: '#374151' }}>Accounted</th>
              <th style={{ textAlign: 'right', padding: '10px 8px' }}>Variance</th>
              <th style={{ textAlign: 'center', padding: '10px 8px' }}>Status</th>
            </tr>
          </thead>
          <tbody>
            {data.materials.map((m: any) => (
              <tr key={m.material} style={{ borderBottom: '1px solid #f3f4f6' }}>
                <td style={{ padding: '8px 12px', fontWeight: 600 }}>
                  {m.material}
                  <div style={{ fontSize: 10, color: '#9ca3af', fontWeight: 400 }}>{m.unit}</div>
                </td>
                <td style={{ textAlign: 'right', padding: '8px 8px', color: '#2563eb' }}>{fmt(m.purchased_cft, 3)}</td>
                <td style={{ textAlign: 'right', padding: '8px 8px', color: '#16a34a' }}>{fmt(m.sales_consumed_cft, 3)}</td>
                <td style={{ textAlign: 'right', padding: '8px 8px', color: '#d97706' }}>
                  {fmt(m.wastage_cft, 3)}
                  {m.wastage_cft > 0 && (
                    <div style={{ fontSize: 10, color: '#9ca3af' }}>
                      {Object.entries(m.wastage_breakdown)
                        .filter(([, v]: any) => v > 0)
                        .map(([t, v]: any) => `${t}: ${fmt(v, 2)}`)
                        .join(' · ')}
                    </div>
                  )}
                </td>
                <td style={{ textAlign: 'right', padding: '8px 8px', color: '#7c3aed' }}>{fmt(m.current_stock_cft, 3)}</td>
                <td style={{ textAlign: 'right', padding: '8px 8px', color: '#374151' }}>{fmt(m.total_accounted_cft, 3)}</td>
                <td style={{ textAlign: 'right', padding: '8px 8px', fontWeight: 700, color: Math.abs(m.variance_cft) < 0.5 ? '#16a34a' : '#dc2626' }}>
                  {m.variance_cft > 0 ? '+' : ''}{fmt(m.variance_cft, 3)}
                  {m.variance_pct != null && (
                    <div style={{ fontSize: 10, fontWeight: 400 }}>{m.variance_pct > 0 ? '+' : ''}{m.variance_pct}%</div>
                  )}
                </td>
                <td style={{ textAlign: 'center', padding: '8px 8px' }}>
                  {m.balanced
                    ? <span style={{ fontSize: 11, color: '#16a34a', fontWeight: 600 }}>✓ OK</span>
                    : <span style={{ fontSize: 11, color: '#dc2626', fontWeight: 600 }}>⚠ Gap</span>}
                </td>
              </tr>
            ))}
          </tbody>
          {/* Totals row */}
          <tfoot>
            <tr style={{ background: '#f9fafb', borderTop: '2px solid #e5e7eb', fontWeight: 700 }}>
              <td style={{ padding: '8px 12px' }}>TOTAL</td>
              <td style={{ textAlign: 'right', padding: '8px 8px', color: '#2563eb' }}>{fmt(s.total_purchased_cft, 3)}</td>
              <td style={{ textAlign: 'right', padding: '8px 8px', color: '#16a34a' }}>{fmt(s.total_sales_consumed_cft, 3)}</td>
              <td style={{ textAlign: 'right', padding: '8px 8px', color: '#d97706' }}>{fmt(s.total_wastage_cft, 3)}</td>
              <td style={{ textAlign: 'right', padding: '8px 8px', color: '#7c3aed' }}>{fmt(s.total_current_stock_cft, 3)}</td>
              <td style={{ textAlign: 'right', padding: '8px 8px' }}>{fmt(s.total_sales_consumed_cft + s.total_wastage_cft + s.total_current_stock_cft, 3)}</td>
              <td style={{ textAlign: 'right', padding: '8px 8px', color: Math.abs(s.total_variance_cft) < 1 ? '#16a34a' : '#dc2626' }}>
                {s.total_variance_cft > 0 ? '+' : ''}{fmt(s.total_variance_cft, 3)}
              </td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

// ── Main page ──────────────────────────────────────────────────────────────

export function MetricsPage() {
  const [tab, setTab] = useState<'sales' | 'production' | 'wastage' | 'reconciliation'>('sales');
  const [months, setMonths] = useState(6);

  const tabStyle = (active: boolean): React.CSSProperties => ({
    padding: '8px 18px', fontSize: 13,
    fontWeight: active ? 700 : 400,
    color: active ? '#1d4ed8' : '#6b7280',
    borderBottom: active ? '2px solid #1d4ed8' : '2px solid transparent',
    background: 'none', border: 'none', cursor: 'pointer',
  });

  return (
    <div style={{ padding: 24 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700 }}>Metrics & Reconciliation</h1>
        <label style={{ fontSize: 12, color: '#6b7280' }}>
          Period:
          <select value={months} onChange={(e) => setMonths(Number(e.target.value))}
            style={{ marginLeft: 6, fontSize: 12, padding: '4px 8px', border: '1px solid #d1d5db', borderRadius: 4 }}>
            <option value={3}>3 months</option>
            <option value={6}>6 months</option>
            <option value={12}>12 months</option>
          </select>
        </label>
      </div>

      <div style={{ display: 'flex', borderBottom: '1px solid #e5e7eb', marginBottom: 20 }}>
        <button style={tabStyle(tab === 'sales')} onClick={() => setTab('sales')}>Sales</button>
        <button style={tabStyle(tab === 'production')} onClick={() => setTab('production')}>Production</button>
        <button style={tabStyle(tab === 'wastage')} onClick={() => setTab('wastage')}>Wastage</button>
        <button style={tabStyle(tab === 'reconciliation')} onClick={() => setTab('reconciliation')}>Reconciliation</button>
      </div>

      {tab === 'sales' && <SalesTab months={months} />}
      {tab === 'production' && <ProductionTab months={months} />}
      {tab === 'wastage' && <WastageTab months={months} />}
      {tab === 'reconciliation' && <ReconciliationTab months={months} />}
    </div>
  );
}
