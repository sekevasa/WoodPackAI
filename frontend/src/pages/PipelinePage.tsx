import React, { useEffect, useState, useCallback } from 'react';
import client from '../api/client';

// ── Types ──────────────────────────────────────────────────────────────────

interface MaterialStatus {
  material: string;
  needed_cft: number;
  available_cft: number;
  sufficient: boolean;
  shortfall_cft: number;
}

interface PipelineOrder {
  order_id: string;
  order_number: string;
  customer_name: string;
  status: string;
  requested_delivery_date: string | null;
  committed_delivery_date: string | null;
  total_quoted_price: number | null;
  material_demand: Record<string, number>;
  material_status: MaterialStatus[];
  feasible_from_current_stock: boolean;
}

interface PipelineData {
  as_of: string;
  total_orders: number;
  fully_covered_orders: number;
  orders: PipelineOrder[];
  remaining_stock_after_pipeline: Record<string, number>;
}

interface RunwayMaterial {
  material: string;
  unit: string;
  qty_free: number;
  qty_in_seasoning: number;
  incoming_po_qty: number;
  total_effective_stock: number;
  total_consumed: number;
  last_supported_order: string | null;
  first_shortfall_order: string | null;
  orders_supported: number;
  remaining_after_pipeline: number;
}

interface RunwayData {
  as_of: string;
  material_runway: RunwayMaterial[];
  order_sequence: Array<{
    order_number: string;
    customer: string;
    status: string;
    delivery_date: string;
    fully_covered: boolean;
    materials: MaterialStatus[];
  }>;
  summary: { total_orders: number; fully_covered: number; partially_covered: number };
}

interface DaysMaterial {
  material: string;
  unit: string;
  qty_free: number;
  qty_in_seasoning: number;
  incoming_po_qty: number;
  avg_daily_consumption_cft: number;
  days_of_stock_current: number | null;
  days_of_stock_with_incoming_po: number | null;
  status: 'CRITICAL' | 'LOW' | 'ADEQUATE' | 'HEALTHY' | 'NO_DEMAND';
}

interface DaysData {
  as_of: string;
  lookback_days: number;
  materials: DaysMaterial[];
}

// ── Helpers ────────────────────────────────────────────────────────────────

const STATUS_COLORS: Record<string, string> = {
  CONFIRMED: '#16a34a',
  IN_PRODUCTION: '#2563eb',
  QUOTED: '#d97706',
  NEGOTIATION: '#7c3aed',
  INQUIRY: '#6b7280',
};

const STOCK_STATUS_COLORS: Record<string, { bg: string; text: string; label: string }> = {
  CRITICAL:  { bg: '#fef2f2', text: '#dc2626', label: 'Critical' },
  LOW:       { bg: '#fffbeb', text: '#d97706', label: 'Low' },
  ADEQUATE:  { bg: '#eff6ff', text: '#2563eb', label: 'Adequate' },
  HEALTHY:   { bg: '#f0fdf4', text: '#16a34a', label: 'Healthy' },
  NO_DEMAND: { bg: '#f9fafb', text: '#6b7280', label: 'No demand' },
};

function Badge({ status }: { status: string }) {
  const color = STATUS_COLORS[status] || '#6b7280';
  return (
    <span style={{
      display: 'inline-block', padding: '2px 8px', borderRadius: 12,
      fontSize: 11, fontWeight: 600, background: color + '20', color,
    }}>
      {status}
    </span>
  );
}

function StockBadge({ status }: { status: string }) {
  const s = STOCK_STATUS_COLORS[status] || STOCK_STATUS_COLORS.NO_DEMAND;
  return (
    <span style={{
      display: 'inline-block', padding: '2px 8px', borderRadius: 12,
      fontSize: 11, fontWeight: 600, background: s.bg, color: s.text,
    }}>
      {s.label}
    </span>
  );
}

function DaysBar({ days, max = 60 }: { days: number | null; max?: number }) {
  if (days === null) return <span style={{ color: '#9ca3af', fontSize: 12 }}>—</span>;
  const pct = Math.min(100, (days / max) * 100);
  const color = days <= 7 ? '#dc2626' : days <= 21 ? '#d97706' : days <= 45 ? '#2563eb' : '#16a34a';
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <div style={{ flex: 1, height: 8, background: '#e5e7eb', borderRadius: 4, overflow: 'hidden' }}>
        <div style={{ width: `${pct}%`, height: '100%', background: color, borderRadius: 4, transition: 'width 0.3s' }} />
      </div>
      <span style={{ fontSize: 12, fontWeight: 600, color, minWidth: 36 }}>{days}d</span>
    </div>
  );
}

function Card({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <div style={{
      background: '#fff', borderRadius: 10, border: '1px solid #e5e7eb',
      padding: '16px 20px', ...style,
    }}>
      {children}
    </div>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h2 style={{ fontSize: 15, fontWeight: 700, color: '#111', margin: '0 0 14px' }}>{children}</h2>;
}

// ── Tab: Inventory Days ────────────────────────────────────────────────────

function InventoryDaysTab({ data }: { data: DaysData }) {
  return (
    <div>
      <p style={{ fontSize: 13, color: '#6b7280', margin: '0 0 16px' }}>
        Based on {data.lookback_days}-day demand average. Sorted by urgency.
      </p>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr style={{ background: '#f9fafb', borderBottom: '1px solid #e5e7eb' }}>
              {['Material', 'Free Stock', 'In Seasoning', 'Incoming PO', 'Avg Daily Use', 'Days (current)', 'Days (+ PO)', 'Status'].map(h => (
                <th key={h} style={{ padding: '8px 12px', textAlign: 'left', fontWeight: 600, color: '#374151', whiteSpace: 'nowrap' }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.materials.map((m, i) => (
              <tr key={m.material} style={{ borderBottom: '1px solid #f3f4f6', background: i % 2 === 0 ? '#fff' : '#fafafa' }}>
                <td style={{ padding: '10px 12px', fontWeight: 600 }}>{m.material}</td>
                <td style={{ padding: '10px 12px' }}>{m.qty_free.toFixed(2)} {m.unit}</td>
                <td style={{ padding: '10px 12px', color: '#6b7280' }}>{m.qty_in_seasoning.toFixed(2)}</td>
                <td style={{ padding: '10px 12px', color: '#2563eb' }}>{m.incoming_po_qty.toFixed(2)}</td>
                <td style={{ padding: '10px 12px', color: '#6b7280' }}>
                  {m.avg_daily_consumption_cft > 0 ? `${m.avg_daily_consumption_cft.toFixed(3)} CFT` : '—'}
                </td>
                <td style={{ padding: '10px 12px', minWidth: 140 }}>
                  <DaysBar days={m.days_of_stock_current} />
                </td>
                <td style={{ padding: '10px 12px', minWidth: 140 }}>
                  <DaysBar days={m.days_of_stock_with_incoming_po} />
                </td>
                <td style={{ padding: '10px 12px' }}>
                  <StockBadge status={m.status} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ── Tab: Inventory Runway ──────────────────────────────────────────────────

function RunwayTab({ data }: { data: RunwayData }) {
  const [expanded, setExpanded] = useState<string | null>(null);

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      {/* Summary cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12 }}>
        <Card>
          <div style={{ fontSize: 12, color: '#6b7280' }}>Total orders in pipeline</div>
          <div style={{ fontSize: 28, fontWeight: 800, color: '#111' }}>{data.summary.total_orders}</div>
        </Card>
        <Card>
          <div style={{ fontSize: 12, color: '#6b7280' }}>Fully covered by stock</div>
          <div style={{ fontSize: 28, fontWeight: 800, color: '#16a34a' }}>{data.summary.fully_covered}</div>
        </Card>
        <Card>
          <div style={{ fontSize: 12, color: '#6b7280' }}>Need procurement</div>
          <div style={{ fontSize: 28, fontWeight: 800, color: '#dc2626' }}>{data.summary.partially_covered}</div>
        </Card>
      </div>

      {/* Per-material runway */}
      <Card>
        <SectionTitle>Material Runway</SectionTitle>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ background: '#f9fafb', borderBottom: '1px solid #e5e7eb' }}>
                {['Material', 'Free Stock', 'Incoming PO', 'Effective Stock', 'Total Consumed', 'Orders Supported', 'Last Supported Order', 'First Shortfall Order', 'Remaining'].map(h => (
                  <th key={h} style={{ padding: '8px 12px', textAlign: 'left', fontWeight: 600, color: '#374151', whiteSpace: 'nowrap' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.material_runway.map((m, i) => (
                <tr key={m.material} style={{ borderBottom: '1px solid #f3f4f6', background: m.first_shortfall_order ? '#fef2f2' : (i % 2 === 0 ? '#fff' : '#fafafa') }}>
                  <td style={{ padding: '10px 12px', fontWeight: 600 }}>{m.material}</td>
                  <td style={{ padding: '10px 12px' }}>{m.qty_free} {m.unit}</td>
                  <td style={{ padding: '10px 12px', color: '#2563eb' }}>{m.incoming_po_qty}</td>
                  <td style={{ padding: '10px 12px', fontWeight: 600 }}>{m.total_effective_stock}</td>
                  <td style={{ padding: '10px 12px' }}>{m.total_consumed}</td>
                  <td style={{ padding: '10px 12px', textAlign: 'center' }}>{m.orders_supported}</td>
                  <td style={{ padding: '10px 12px', color: '#16a34a' }}>{m.last_supported_order || '—'}</td>
                  <td style={{ padding: '10px 12px' }}>
                    {m.first_shortfall_order
                      ? <span style={{ color: '#dc2626', fontWeight: 600 }}>⚠ {m.first_shortfall_order}</span>
                      : <span style={{ color: '#16a34a' }}>✓ All covered</span>}
                  </td>
                  <td style={{ padding: '10px 12px', color: m.remaining_after_pipeline < 0 ? '#dc2626' : '#374151' }}>
                    {m.remaining_after_pipeline} {m.unit}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Order sequence */}
      <Card>
        <SectionTitle>Order Sequence (Waterfall)</SectionTitle>
        <div style={{ display: 'grid', gap: 8 }}>
          {data.order_sequence.map((order, idx) => (
            <div key={order.order_number}
              style={{
                border: `1px solid ${order.fully_covered ? '#d1fae5' : '#fecaca'}`,
                borderRadius: 8,
                background: order.fully_covered ? '#f0fdf4' : '#fef2f2',
                overflow: 'hidden',
              }}
            >
              <div
                style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 14px', cursor: 'pointer' }}
                onClick={() => setExpanded(expanded === order.order_number ? null : order.order_number)}
              >
                <span style={{ fontSize: 12, color: '#9ca3af', minWidth: 24 }}>#{idx + 1}</span>
                <span style={{ fontWeight: 700, fontSize: 13 }}>{order.order_number}</span>
                <span style={{ fontSize: 13, color: '#374151' }}>{order.customer}</span>
                <Badge status={order.status} />
                {order.delivery_date && (
                  <span style={{ fontSize: 12, color: '#6b7280', marginLeft: 'auto' }}>
                    📅 {order.delivery_date}
                  </span>
                )}
                <span style={{ fontSize: 13, marginLeft: order.delivery_date ? 8 : 'auto' }}>
                  {order.fully_covered
                    ? <span style={{ color: '#16a34a', fontWeight: 600 }}>✓ Covered</span>
                    : <span style={{ color: '#dc2626', fontWeight: 600 }}>⚠ Shortfall</span>}
                </span>
                <span style={{ fontSize: 11, color: '#9ca3af' }}>{expanded === order.order_number ? '▲' : '▼'}</span>
              </div>
              {expanded === order.order_number && (
                <div style={{ borderTop: '1px solid #e5e7eb', padding: '10px 14px' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                    <thead>
                      <tr style={{ color: '#6b7280' }}>
                        <th style={{ textAlign: 'left', padding: '4px 8px' }}>Material</th>
                        <th style={{ textAlign: 'right', padding: '4px 8px' }}>Needed (CFT)</th>
                        <th style={{ textAlign: 'right', padding: '4px 8px' }}>Available (CFT)</th>
                        <th style={{ textAlign: 'right', padding: '4px 8px' }}>Shortfall</th>
                      </tr>
                    </thead>
                    <tbody>
                      {order.materials.map(m => (
                        <tr key={m.material} style={{ borderTop: '1px solid #f3f4f6' }}>
                          <td style={{ padding: '4px 8px', fontWeight: 500 }}>{m.material}</td>
                          <td style={{ padding: '4px 8px', textAlign: 'right' }}>{m.needed_cft}</td>
                          <td style={{ padding: '4px 8px', textAlign: 'right', color: m.sufficient ? '#16a34a' : '#dc2626' }}>
                            {m.available_cft}
                          </td>
                          <td style={{ padding: '4px 8px', textAlign: 'right', color: '#dc2626', fontWeight: m.shortfall_cft > 0 ? 600 : 400 }}>
                            {m.shortfall_cft > 0 ? `−${m.shortfall_cft}` : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ))}
          {data.order_sequence.length === 0 && (
            <p style={{ color: '#9ca3af', fontSize: 13, textAlign: 'center', padding: 20 }}>No active orders in pipeline.</p>
          )}
        </div>
      </Card>
    </div>
  );
}

// ── Tab: Order Pipeline ────────────────────────────────────────────────────

function OrderPipelineTab({ data }: { data: PipelineData }) {
  const allMaterials = Array.from(
    new Set(data.orders.flatMap(o => Object.keys(o.material_demand)))
  );

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12 }}>
        <Card>
          <div style={{ fontSize: 12, color: '#6b7280' }}>Active orders</div>
          <div style={{ fontSize: 28, fontWeight: 800 }}>{data.total_orders}</div>
        </Card>
        <Card>
          <div style={{ fontSize: 12, color: '#6b7280' }}>Covered by current stock</div>
          <div style={{ fontSize: 28, fontWeight: 800, color: '#16a34a' }}>{data.fully_covered_orders}</div>
        </Card>
        <Card>
          <div style={{ fontSize: 12, color: '#6b7280' }}>Need procurement</div>
          <div style={{ fontSize: 28, fontWeight: 800, color: '#dc2626' }}>{data.total_orders - data.fully_covered_orders}</div>
        </Card>
      </div>

      <Card>
        <SectionTitle>Pipeline — Material Demand per Order</SectionTitle>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead>
              <tr style={{ background: '#f9fafb', borderBottom: '1px solid #e5e7eb' }}>
                <th style={{ padding: '8px 12px', textAlign: 'left', fontWeight: 600 }}>Order</th>
                <th style={{ padding: '8px 12px', textAlign: 'left', fontWeight: 600 }}>Customer</th>
                <th style={{ padding: '8px 12px', textAlign: 'left', fontWeight: 600 }}>Status</th>
                <th style={{ padding: '8px 12px', textAlign: 'left', fontWeight: 600 }}>Delivery</th>
                {allMaterials.map(m => (
                  <th key={m} style={{ padding: '8px 12px', textAlign: 'right', fontWeight: 600, whiteSpace: 'nowrap' }}>{m} (CFT)</th>
                ))}
                <th style={{ padding: '8px 12px', textAlign: 'center', fontWeight: 600 }}>Stock OK?</th>
                <th style={{ padding: '8px 12px', textAlign: 'right', fontWeight: 600 }}>Value (₹)</th>
              </tr>
            </thead>
            <tbody>
              {data.orders.map((order, i) => (
                <tr key={order.order_id} style={{
                  borderBottom: '1px solid #f3f4f6',
                  background: !order.feasible_from_current_stock ? '#fef2f2' : (i % 2 === 0 ? '#fff' : '#fafafa'),
                }}>
                  <td style={{ padding: '10px 12px', fontWeight: 700 }}>{order.order_number}</td>
                  <td style={{ padding: '10px 12px' }}>{order.customer_name}</td>
                  <td style={{ padding: '10px 12px' }}><Badge status={order.status} /></td>
                  <td style={{ padding: '10px 12px', color: '#6b7280', whiteSpace: 'nowrap' }}>
                    {order.committed_delivery_date || order.requested_delivery_date || '—'}
                  </td>
                  {allMaterials.map(m => {
                    const ms = order.material_status.find(s => s.material === m);
                    return (
                      <td key={m} style={{ padding: '10px 12px', textAlign: 'right' }}>
                        {ms ? (
                          <span style={{ color: ms.sufficient ? '#374151' : '#dc2626', fontWeight: ms.sufficient ? 400 : 600 }}>
                            {ms.needed_cft.toFixed(2)}
                            {!ms.sufficient && <span style={{ fontSize: 10 }}> (−{ms.shortfall_cft.toFixed(2)})</span>}
                          </span>
                        ) : '—'}
                      </td>
                    );
                  })}
                  <td style={{ padding: '10px 12px', textAlign: 'center' }}>
                    {order.feasible_from_current_stock
                      ? <span style={{ color: '#16a34a', fontSize: 16 }}>✓</span>
                      : <span style={{ color: '#dc2626', fontSize: 16 }}>⚠</span>}
                  </td>
                  <td style={{ padding: '10px 12px', textAlign: 'right', color: '#374151' }}>
                    {order.total_quoted_price ? `₹${order.total_quoted_price.toLocaleString('en-IN')}` : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
            {/* Remaining stock row */}
            {Object.keys(data.remaining_stock_after_pipeline).length > 0 && (
              <tfoot>
                <tr style={{ background: '#f0fdf4', borderTop: '2px solid #d1fae5' }}>
                  <td colSpan={4} style={{ padding: '8px 12px', fontWeight: 700, fontSize: 12, color: '#16a34a' }}>
                    Remaining after all orders
                  </td>
                  {allMaterials.map(m => (
                    <td key={m} style={{ padding: '8px 12px', textAlign: 'right', fontWeight: 600, color: '#16a34a' }}>
                      {(data.remaining_stock_after_pipeline[m] ?? 0).toFixed(2)}
                    </td>
                  ))}
                  <td colSpan={2} />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </Card>
    </div>
  );
}

// ── Main page ──────────────────────────────────────────────────────────────

type Tab = 'pipeline' | 'runway' | 'days';

export function PipelinePage() {
  const [tab, setTab] = useState<Tab>('runway');
  const [pipelineData, setPipelineData] = useState<PipelineData | null>(null);
  const [runwayData, setRunwayData] = useState<RunwayData | null>(null);
  const [daysData, setDaysData] = useState<DaysData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (t: Tab) => {
    setLoading(true);
    setError(null);
    try {
      if (t === 'pipeline' && !pipelineData) {
        const r = await client.get('/pipeline/orders');
        setPipelineData(r.data);
      } else if (t === 'runway' && !runwayData) {
        const r = await client.get('/pipeline/inventory-runway');
        setRunwayData(r.data);
      } else if (t === 'days' && !daysData) {
        const r = await client.get('/pipeline/inventory-days');
        setDaysData(r.data);
      }
    } catch (e: any) {
      setError(e.response?.data?.detail || 'Failed to load data');
    } finally {
      setLoading(false);
    }
  }, [pipelineData, runwayData, daysData]);

  useEffect(() => { load(tab); }, [tab]);

  const refresh = () => {
    setPipelineData(null);
    setRunwayData(null);
    setDaysData(null);
    setTimeout(() => load(tab), 50);
  };

  const tabs: { key: Tab; label: string; desc: string }[] = [
    { key: 'runway', label: 'Inventory Runway', desc: 'Which order depletes each material' },
    { key: 'pipeline', label: 'Order Pipeline', desc: 'Material demand per order in sequence' },
    { key: 'days', label: 'Days of Stock', desc: 'How long current stock lasts at current demand' },
  ];

  return (
    <div style={{ padding: 24, maxWidth: 1400, margin: '0 auto' }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
        <div>
          <h1 style={{ fontSize: 20, fontWeight: 800, margin: 0 }}>Order Pipeline & Inventory Runway</h1>
          <p style={{ fontSize: 13, color: '#6b7280', margin: '4px 0 0' }}>
            See how far your current stock stretches across pending orders
          </p>
        </div>
        <button
          onClick={refresh}
          style={{ padding: '8px 16px', borderRadius: 8, border: '1px solid #e5e7eb', background: '#fff', cursor: 'pointer', fontSize: 13 }}
        >
          ↻ Refresh
        </button>
      </div>

      {/* Tabs */}
      <div style={{ display: 'flex', gap: 4, marginBottom: 20, background: '#f3f4f6', borderRadius: 10, padding: 4 }}>
        {tabs.map(t => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            style={{
              flex: 1, padding: '10px 16px', borderRadius: 8, border: 'none', cursor: 'pointer',
              background: tab === t.key ? '#fff' : 'transparent',
              boxShadow: tab === t.key ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
              fontWeight: tab === t.key ? 700 : 400,
              fontSize: 13, color: tab === t.key ? '#111' : '#6b7280',
              transition: 'all 0.15s',
            }}
          >
            <div>{t.label}</div>
            <div style={{ fontSize: 11, fontWeight: 400, color: '#9ca3af', marginTop: 2 }}>{t.desc}</div>
          </button>
        ))}
      </div>

      {/* Content */}
      {loading && (
        <div style={{ textAlign: 'center', padding: 60, color: '#6b7280' }}>
          <div style={{ fontSize: 24, marginBottom: 8 }}>⏳</div>
          Loading...
        </div>
      )}
      {error && (
        <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 8, padding: 16, color: '#dc2626', fontSize: 13 }}>
          {error}
        </div>
      )}
      {!loading && !error && (
        <>
          {tab === 'runway' && runwayData && <RunwayTab data={runwayData} />}
          {tab === 'pipeline' && pipelineData && <OrderPipelineTab data={pipelineData} />}
          {tab === 'days' && daysData && <InventoryDaysTab data={daysData} />}
        </>
      )}
    </div>
  );
}
