import React, { useEffect, useState, useCallback } from 'react';
import { agentsApi, ordersApi, inventoryApi, procurementApi } from '../api/client';
import { useWebSocketConnected, useWebSocketEvent } from '../hooks/useWebSocket';

const fmtInr = (n: number) => '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: 0 });

function KpiTile({ label, value, sub, color = '#111' }: {
  label: string; value: string | number; sub?: string; color?: string;
}) {
  return (
    <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 10, padding: '16px 20px', flex: 1, minWidth: 130 }}>
      <div style={{ fontSize: 11, color: '#6b7280', marginBottom: 4, textTransform: 'uppercase', letterSpacing: '0.04em' }}>{label}</div>
      <div style={{ fontSize: 26, fontWeight: 800, color }}>{value}</div>
      {sub && <div style={{ fontSize: 11, color: '#9ca3af', marginTop: 3 }}>{sub}</div>}
    </div>
  );
}

const STATUS_COLOR: Record<string, string> = {
  CONFIRMED: '#2563eb', IN_PRODUCTION: '#0891b2', QUOTED: '#d97706',
  NEGOTIATION: '#db2777', DELIVERED: '#16a34a', INQUIRY: '#6b7280',
};

export function Dashboard() {
  const [approvals, setApprovals] = useState<any[]>([]);
  const [salesOrders, setSalesOrders] = useState<any[]>([]);
  const [inventory, setInventory] = useState<any[]>([]);
  const [shortfalls, setShortfalls] = useState<any[]>([]);
  const [wsEvents, setWsEvents] = useState<string[]>([]);
  const [lastRefresh, setLastRefresh] = useState('');
  const connected = useWebSocketConnected();

  useWebSocketEvent('*', (data: any) => {
    setWsEvents((prev) => [
      `${new Date().toLocaleTimeString()}: ${data.type || JSON.stringify(data)}`,
      ...prev.slice(0, 9),
    ]);
  });

  const load = useCallback(async () => {
    const [a, s, inv, sf] = await Promise.all([
      agentsApi.getApprovals('PENDING'),
      ordersApi.getSalesOrders(),
      inventoryApi.getInventory(),
      procurementApi.getShortfalls().catch(() => null),
    ]);
    setApprovals(a);
    setSalesOrders(s);
    setInventory(inv);
    setShortfalls(sf?.shortfalls || []);
    setLastRefresh(new Date().toLocaleTimeString());
  }, []);

  useEffect(() => { load(); }, [load]);
  useWebSocketEvent('plan_refresh', () => { load(); });
  useWebSocketEvent('po_created', () => { load(); });

  const active = salesOrders.filter((o) => ['CONFIRMED', 'IN_PRODUCTION', 'QUOTED', 'NEGOTIATION'].includes(o.status));
  const inProduction = salesOrders.filter((o) => o.status === 'IN_PRODUCTION').length;
  const confirmed = salesOrders.filter((o) => o.status === 'CONFIRMED').length;
  const totalValue = active.reduce((s, o) => s + (o.total_quoted_price || 0), 0);

  return (
    <div style={{ padding: 24 }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700 }}>WoodPack AI</h1>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          {lastRefresh && <span style={{ fontSize: 11, color: '#9ca3af' }}>Updated {lastRefresh}</span>}
          <span style={{ fontSize: 12, color: connected ? '#16a34a' : '#dc2626', fontWeight: 600 }}>
            ● {connected ? 'Live' : 'Disconnected'}
          </span>
        </div>
      </div>

      {/* KPI row */}
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 20 }}>
        <KpiTile label="Active Orders" value={active.length} color="#111" sub="in pipeline" />
        <KpiTile label="In Production" value={inProduction} color="#0891b2" sub="being manufactured" />
        <KpiTile label="Confirmed" value={confirmed} color="#2563eb" sub="awaiting production" />
        <KpiTile label="Order Value" value={fmtInr(totalValue)} color="#16a34a" sub="active pipeline" />
        <KpiTile
          label="Pending Approvals"
          value={approvals.length}
          color={approvals.length > 0 ? '#d97706' : '#16a34a'}
        />
        {shortfalls.length > 0 && (
          <KpiTile label="Material Shortfalls" value={shortfalls.length} color="#dc2626" sub="orders at risk" />
        )}
      </div>

      {/* Alerts */}
      {shortfalls.length > 0 && (
        <div style={{ background: '#fff7ed', border: '1px solid #fed7aa', borderRadius: 8, padding: '10px 16px', fontSize: 13, marginBottom: 20 }}>
          <span style={{ fontWeight: 600, color: '#d97706' }}>⚡ Material shortfalls: </span>
          {shortfalls.map((s: any) => `${s.material_name} (${s.shortfall_qty?.toFixed(1)} ${s.unit})`).join(' · ')}
          <span style={{ color: '#6b7280', marginLeft: 8 }}>→ Go to Procurement</span>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
        {/* Active Orders */}
        <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 10, padding: 16 }}>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 12 }}>Active Orders</div>
          {active.length === 0 ? (
            <p style={{ color: '#9ca3af', fontSize: 13 }}>No active orders</p>
          ) : (
            <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ color: '#6b7280', borderBottom: '1px solid #e5e7eb' }}>
                  <th style={{ textAlign: 'left', padding: '4px 0' }}>Order</th>
                  <th style={{ textAlign: 'left', padding: '4px 0' }}>Status</th>
                  <th style={{ textAlign: 'right', padding: '4px 0' }}>Value</th>
                  <th style={{ textAlign: 'right', padding: '4px 0' }}>Delivery</th>
                </tr>
              </thead>
              <tbody>
                {active.slice(0, 8).map((o: any) => (
                  <tr key={o.id} style={{ borderTop: '1px solid #f3f4f6' }}>
                    <td style={{ padding: '5px 0' }}>
                      <div style={{ fontWeight: 600 }}>{o.order_number}</div>
                    </td>
                    <td style={{ padding: '5px 0' }}>
                      <span style={{ fontSize: 10, padding: '2px 6px', borderRadius: 8, background: (STATUS_COLOR[o.status] || '#6b7280') + '18', color: STATUS_COLOR[o.status] || '#6b7280', fontWeight: 600 }}>
                        {o.status}
                      </span>
                    </td>
                    <td style={{ textAlign: 'right', padding: '5px 0', color: '#374151' }}>
                      {o.total_quoted_price ? fmtInr(o.total_quoted_price) : '—'}
                    </td>
                    <td style={{ textAlign: 'right', padding: '5px 0', color: '#6b7280', fontSize: 11 }}>
                      {o.committed_delivery_date || o.requested_delivery_date || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Inventory Snapshot */}
        <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 10, padding: 16 }}>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 12 }}>Inventory Snapshot</div>
          {inventory.length === 0 ? (
            <p style={{ color: '#9ca3af', fontSize: 13 }}>No inventory data</p>
          ) : (
            <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ color: '#6b7280', borderBottom: '1px solid #e5e7eb' }}>
                  <th style={{ textAlign: 'left', padding: '4px 0' }}>Material</th>
                  <th style={{ textAlign: 'right', padding: '4px 0' }}>Free</th>
                  <th style={{ textAlign: 'right', padding: '4px 0' }}>Reserved</th>
                  <th style={{ textAlign: 'right', padding: '4px 0' }}>Unit</th>
                </tr>
              </thead>
              <tbody>
                {inventory.map((i: any) => (
                  <tr key={i.id} style={{ borderTop: '1px solid #f3f4f6' }}>
                    <td style={{ padding: '4px 0' }}>{i.material_name}</td>
                    <td style={{ textAlign: 'right', color: i.quantity_free < 10 ? '#dc2626' : '#16a34a' }}>{i.quantity_free?.toFixed(1)}</td>
                    <td style={{ textAlign: 'right', color: '#6b7280' }}>{i.quantity_reserved?.toFixed(1)}</td>
                    <td style={{ textAlign: 'right', color: '#6b7280' }}>{i.unit}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Pending Approvals */}
        <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 10, padding: 16 }}>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 12 }}>Pending Approvals</div>
          {approvals.length === 0 ? (
            <p style={{ color: '#9ca3af', fontSize: 13 }}>No pending approvals</p>
          ) : (
            approvals.slice(0, 5).map((a: any) => (
              <div key={a.id} style={{ padding: '8px 0', borderBottom: '1px solid #f3f4f6', fontSize: 13 }}>
                <span style={{ fontWeight: 600 }}>{a.title}</span>
                <span style={{ color: '#6b7280', marginLeft: 8, fontSize: 11 }}>{a.approval_type}</span>
              </div>
            ))
          )}
        </div>

        {/* Live Agent Activity */}
        <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 10, padding: 16 }}>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 12 }}>Live Agent Activity</div>
          {wsEvents.length === 0 ? (
            <p style={{ color: '#9ca3af', fontSize: 13 }}>Waiting for agent events...</p>
          ) : (
            wsEvents.map((e, i) => (
              <div key={i} style={{ fontSize: 12, color: '#374151', padding: '3px 0', borderBottom: '1px solid #f9fafb' }}>{e}</div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
