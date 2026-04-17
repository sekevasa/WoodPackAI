import React, { useState, useEffect, useCallback } from 'react';
import { inventoryOrdersApi } from '../api/client';
import { Species, computeCft, buildMatCode, CreateOrderPayload, fromMm } from '../utils/orderGrid';
import { OrderGrid } from './OrderGrid';

interface ReconcileGridProps {
  order: { id: string; order_number: string };
  species: Species[];
  onDone: () => void;
  onCancel: () => void;
}

const th: React.CSSProperties = {
  padding: '7px 8px', fontSize: 11, color: '#6b7280', fontWeight: 600,
  textTransform: 'uppercase', letterSpacing: '0.04em', background: '#f9fafb',
  borderBottom: '1px solid #e5e7eb', whiteSpace: 'nowrap', textAlign: 'left',
};
const td: React.CSSProperties = { padding: '6px 8px', fontSize: 12, borderBottom: '1px solid #f3f4f6', verticalAlign: 'middle' };
const inp: React.CSSProperties = { padding: '4px 6px', fontSize: 12, border: '1px solid #1d4ed8', borderRadius: 4, width: 80, boxSizing: 'border-box' as const };

export function ReconcileGrid({ order, species, onDone, onCancel }: ReconcileGridProps) {
  const [items, setItems] = useState<any[]>([]);
  const [receivedQty, setReceivedQty] = useState<Record<string, string>>({});
  const [excludedIds, setExcludedIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [showAddItems, setShowAddItems] = useState(false);

  const load = useCallback(async (preserveQty = false) => {
    setLoading(true);
    try {
      const detail = await inventoryOrdersApi.getOrder(order.id);
      const its = detail.items || [];
      setItems(its);
      if (!preserveQty) {
        // Restore saved received_quantity if present, otherwise default to ordered quantity (0 for additional rows)
        const init: Record<string, string> = {};
        its.forEach((it: any) => {
          const isAdditional = it.ordered_cft === 0;
          if (it.received_quantity != null) {
            init[it.id] = String(it.received_quantity);
          } else {
            init[it.id] = isAdditional ? '0' : String(it.quantity);
          }
        });
        setReceivedQty(init);
      } else {
        // Only initialise qty for newly added items; keep existing user edits
        setReceivedQty((prev) => {
          const next = { ...prev };
          its.forEach((it: any) => {
            if (!(it.id in next)) {
              const isAdditional = it.ordered_cft === 0;
              next[it.id] = it.received_quantity != null ? String(it.received_quantity) : (isAdditional ? '0' : String(it.quantity));
            }
          });
          return next;
        });
      }
    } catch {
      setError('Failed to load order items');
    } finally {
      setLoading(false);
    }
  }, [order.id]);

  useEffect(() => { load(); }, [load]);

  const buildSavePayload = () => ({
    items: items.map((it) => ({
      item_id: it.id,
      received_quantity: excludedIds.has(it.id) ? 0 : parseInt(receivedQty[it.id] ?? '0', 10),
    })),
  });

  const handleSave = async () => {
    setError('');
    setSaving(true);
    try {
      await inventoryOrdersApi.saveDraft(order.id, buildSavePayload());
    } catch (e: any) {
      setError(e?.response?.data?.detail || 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async () => {
    setError('');
    for (const it of items) {
      if (excludedIds.has(it.id)) continue;
      const qty = parseInt(receivedQty[it.id] ?? '', 10);
      if (isNaN(qty) || qty < 0) {
        setError(`Invalid received qty for ${buildMatCode(it.wood_code, it.length_mm, it.width_mm, it.thickness_mm, it.ht_nt)}`);
        return;
      }
    }
    setSubmitting(true);
    try {
      await inventoryOrdersApi.reconcile(order.id, buildSavePayload());
      onDone();
    } catch (e: any) {
      setError(e?.response?.data?.detail || 'Reconciliation failed');
    } finally {
      setSubmitting(false);
    }
  };

  // Saves the new rows to DB immediately (no inventory change), then reloads so they appear in the main table
  const handleAddItems = async (payload: CreateOrderPayload): Promise<void> => {
    await inventoryOrdersApi.saveDraft(order.id, {
      items: items.map((it) => ({
        item_id: it.id,
        received_quantity: excludedIds.has(it.id) ? 0 : parseInt(receivedQty[it.id] ?? '0', 10),
      })),
      additional_items: payload.items,
    });
    await load(true);
    setShowAddItems(false);
  };

  if (loading) return <div style={{ padding: 20, color: '#9ca3af', fontSize: 13 }}>Loading order…</div>;

  const activeItems = items.filter((it) => !excludedIds.has(it.id));
  const totalOrderedCft = activeItems.reduce((s, it) => s + computeCft(it.length_mm, it.width_mm, it.thickness_mm, it.ordered_cft === 0 ? 0 : it.quantity), 0);
  const totalReceivedCft = activeItems.reduce((s, it) => {
    const qty = parseInt(receivedQty[it.id] ?? '0', 10) || 0;
    return s + computeCft(it.length_mm, it.width_mm, it.thickness_mm, qty);
  }, 0);
  const cftDiff = totalOrderedCft - totalReceivedCft;

  return (
    <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 10, padding: 20, marginBottom: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
        <div>
          <div style={{ fontSize: 15, fontWeight: 700 }}>Reconcile Order #{order.order_number}</div>
          <div style={{ fontSize: 12, color: '#6b7280', marginTop: 2 }}>Enter received quantities. CFT is calculated automatically.</div>
        </div>
        <div style={{ textAlign: 'right', fontSize: 12 }}>
          <div style={{ color: '#6b7280' }}>
            Ordered: <strong>{activeItems.reduce((s, it) => s + (it.ordered_cft === 0 ? 0 : it.quantity), 0)} pcs</strong> ({totalOrderedCft.toFixed(4)} CFT)
          </div>
          <div style={{ color: cftDiff > 0.001 ? '#d97706' : '#16a34a' }}>
            Received: <strong>{activeItems.reduce((s, it) => s + (parseInt(receivedQty[it.id] ?? '0', 10) || 0), 0)} pcs</strong> ({totalReceivedCft.toFixed(4)} CFT)
            {cftDiff > 0.001 && <span style={{ marginLeft: 6, color: '#dc2626' }}>Δ {cftDiff.toFixed(4)} CFT short</span>}
          </div>
        </div>
      </div>

      <div style={{ overflowX: 'auto', border: '1px solid #e5e7eb', borderRadius: 6, marginBottom: 12 }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <th style={th}>#</th>
              <th style={th}>Material Code</th>
              <th style={th}>L × W × T</th>
              <th style={th}>HT/NT</th>
              <th style={{ ...th, textAlign: 'right' }}>Ordered Qty</th>
              <th style={{ ...th, textAlign: 'right' }}>Ordered CFT</th>
              <th style={{ ...th, color: '#1d4ed8' }}>Received Qty *</th>
              <th style={{ ...th, textAlign: 'right', color: '#1d4ed8' }}>Received CFT</th>
              <th style={{ ...th, textAlign: 'right' }}>Diff</th>
              <th style={th}></th>
            </tr>
          </thead>
          <tbody>
            {items.map((it, idx) => {
              const excluded = excludedIds.has(it.id);
              const isAdditional = it.ordered_cft === 0;
              const orderedQty = isAdditional ? 0 : it.quantity;
              const ordCft = computeCft(it.length_mm, it.width_mm, it.thickness_mm, orderedQty);
              const recQty = excluded ? 0 : (parseInt(receivedQty[it.id] ?? '0', 10) || 0);
              const recCft = computeCft(it.length_mm, it.width_mm, it.thickness_mm, recQty);
              const diff = recQty - orderedQty;
              const isInvalid = !excluded && isNaN(parseInt(receivedQty[it.id] ?? '', 10));
              return (
                <tr key={it.id} style={{ background: excluded ? '#fafafa' : idx % 2 === 0 ? '#fff' : '#fafafa', opacity: excluded ? 0.4 : 1 }}>
                  <td style={{ ...td, color: '#9ca3af' }}>{idx + 1}</td>
                  <td style={{ ...td, fontFamily: 'monospace', fontSize: 11, color: '#1d4ed8' }}>
                    {buildMatCode(it.wood_code, it.length_mm, it.width_mm, it.thickness_mm, it.ht_nt)}
                  </td>
                  <td style={{ ...td, color: '#6b7280' }}>
                    <div style={{ fontSize: 12 }}>{it.length_mm} × {it.width_mm} × {it.thickness_mm} <span style={{ color: '#9ca3af', fontSize: 10 }}>mm</span></div>
                    <div style={{ fontSize: 10, color: '#9ca3af', marginTop: 1 }}>
                      {fromMm(it.length_mm, 'length', 'FT_IN').toFixed(2)}ft × {fromMm(it.width_mm, 'width', 'FT_IN').toFixed(2)}in × {fromMm(it.thickness_mm, 'thickness', 'FT_IN').toFixed(2)}in
                    </div>
                  </td>
                  <td style={td}>{it.ht_nt}</td>
                  <td style={{ ...td, textAlign: 'right' }}>{orderedQty}</td>
                  <td style={{ ...td, textAlign: 'right', color: '#6b7280' }}>{ordCft.toFixed(4)}</td>
                  <td style={{ ...td, textAlign: 'center' }}>
                    {excluded ? (
                      <span style={{ fontSize: 11, color: '#9ca3af' }}>excluded</span>
                    ) : (
                      <input
                        style={{ ...inp, border: isInvalid ? '1px solid #dc2626' : '1px solid #1d4ed8' }}
                        type="number"
                        min={0}
                        value={receivedQty[it.id] ?? ''}
                        onChange={(e) => setReceivedQty((p) => ({ ...p, [it.id]: e.target.value }))}
                      />
                    )}
                  </td>
                  <td style={{ ...td, textAlign: 'right', fontWeight: 600, color: '#1d4ed8' }}>{excluded ? '—' : recCft.toFixed(4)}</td>
                  <td style={{ ...td, textAlign: 'right', fontWeight: diff !== 0 ? 600 : 400, color: diff < 0 ? '#dc2626' : diff > 0 ? '#16a34a' : '#9ca3af' }}>
                    {excluded ? '—' : (diff > 0 ? `+${diff}` : diff)}
                  </td>
                  <td style={{ ...td, textAlign: 'center' }}>
                    {excluded ? (
                      <button
                        onClick={() => setExcludedIds((p) => { const n = new Set(p); n.delete(it.id); return n; })}
                        style={{ padding: '2px 7px', fontSize: 11, background: '#f0fdf4', color: '#16a34a', border: '1px solid #bbf7d0', borderRadius: 4, cursor: 'pointer' }}
                        title="Restore row"
                      >↩</button>
                    ) : (
                      <button
                        onClick={() => setExcludedIds((p) => { const n = new Set(p); n.add(it.id); return n; })}
                        style={{ padding: '2px 7px', fontSize: 11, background: '#fef2f2', color: '#dc2626', border: '1px solid #fca5a5', borderRadius: 4, cursor: 'pointer' }}
                        title="Exclude row (received qty = 0)"
                      >✕</button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Add extra items — persisted immediately to DB without changing order status */}
      {!showAddItems ? (
        <button
          onClick={() => setShowAddItems(true)}
          style={{ padding: '5px 12px', fontSize: 12, background: '#f0f9ff', color: '#1d4ed8', border: '1px solid #bae6fd', borderRadius: 6, cursor: 'pointer', marginBottom: 12 }}
        >
          + Add Extra Items Received
        </button>
      ) : (
        <div style={{ marginBottom: 12 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: '#374151', marginBottom: 8 }}>Extra Items Received</div>
          <OrderGrid
            species={species}
            onSubmit={handleAddItems}
            onCancel={() => setShowAddItems(false)}
            submitLabel="Add Items"
            hideHeader
          />
        </div>
      )}

      {error && <div style={{ color: '#dc2626', fontSize: 12, marginBottom: 8 }}>{error}</div>}

      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        <button onClick={onCancel} style={{ padding: '7px 16px', fontSize: 13, background: '#f3f4f6', color: '#374151', border: '1px solid #d1d5db', borderRadius: 6, cursor: 'pointer' }}>
          Cancel
        </button>
        <button onClick={handleSave} disabled={saving || submitting} style={{ padding: '7px 16px', fontSize: 13, background: '#f0fdf4', color: '#16a34a', border: '1px solid #bbf7d0', borderRadius: 6, cursor: 'pointer' }}>
          {saving ? 'Saving…' : 'Save'}
        </button>
        <button onClick={handleSubmit} disabled={submitting || saving} style={{ padding: '7px 16px', fontSize: 13, background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer' }}>
          {submitting ? 'Confirming…' : 'Confirm Receipt'}
        </button>
      </div>
    </div>
  );
}
