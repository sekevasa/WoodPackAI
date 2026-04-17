import React, { useEffect, useState, useCallback } from 'react';
import { inventoryOrdersApi, speciesApi } from '../api/client';
import { OrderGrid } from '../components/OrderGrid';
import { ReconcileGrid } from '../components/ReconcileGrid';
import { Species, CreateOrderPayload, fromMm, detectUnitMode, toMm, buildMatCode } from '../utils/orderGrid';

const inp: React.CSSProperties = { width: '100%', padding: '7px 10px', fontSize: 13, border: '1px solid #d1d5db', borderRadius: 6, boxSizing: 'border-box' };
const lbl: React.CSSProperties = { display: 'block', fontSize: 11, color: '#6b7280', marginBottom: 3, marginTop: 10, textTransform: 'uppercase', letterSpacing: '0.04em' };
const btnPrimary: React.CSSProperties = { padding: '7px 16px', fontSize: 13, background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer' };
const btnGhost: React.CSSProperties = { padding: '7px 16px', fontSize: 13, background: '#f3f4f6', color: '#374151', border: '1px solid #d1d5db', borderRadius: 6, cursor: 'pointer' };
const btnDanger: React.CSSProperties = { padding: '4px 10px', fontSize: 11, background: '#fef2f2', color: '#dc2626', border: '1px solid #fca5a5', borderRadius: 4, cursor: 'pointer' };
const btnEdit: React.CSSProperties = { padding: '4px 10px', fontSize: 11, background: '#eff6ff', color: '#2563eb', border: '1px solid #bfdbfe', borderRadius: 4, cursor: 'pointer' };
const th: React.CSSProperties = { textAlign: 'left', padding: '9px 12px', fontSize: 11, color: '#6b7280', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em', background: '#f9fafb', borderBottom: '1px solid #e5e7eb' };
const td: React.CSSProperties = { padding: '8px 12px', fontSize: 13, borderBottom: '1px solid #f3f4f6' };

const STATUS_COLORS: Record<string, string> = {
  DRAFT: '#6b7280', ORDERED: '#2563eb', PARTIALLY_RECEIVED: '#d97706',
  RECEIVED: '#16a34a', CANCELLED: '#dc2626',
};

function fmtCft(l: number, w: number, t: number, qty: number) {
  return ((l * w * t) / 1_728_000 * qty).toFixed(4);
}

// -- Create Order Modal -------------------------------------------------------
function CreateOrderModal({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [species, setSpecies] = useState<any[]>([]);
  const [form, setForm] = useState<any>({ order_date: new Date().toISOString().slice(0, 10), items: [] });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { speciesApi.getSpecies().then(setSpecies).catch(() => {}); }, []);

  const addItem = () => setForm((p: any) => ({
    ...p,
    items: [...p.items, { wood_code: '', length_mm: '', width_mm: '', thickness_mm: '', ht_nt: 'NT', quantity: 1, notes: '' }],
  }));

  const removeItem = (i: number) => setForm((p: any) => ({ ...p, items: p.items.filter((_: any, idx: number) => idx !== i) }));

  const updateItem = (i: number, k: string, v: any) =>
    setForm((p: any) => ({ ...p, items: p.items.map((it: any, idx: number) => idx === i ? { ...it, [k]: v } : it) }));

  const fTop = (k: string) => (e: any) => setForm((p: any) => ({ ...p, [k]: e.target.value }));

  const submit = async () => {
    if (!form.items.length) { setError('Add at least one item'); return; }
    for (const it of form.items) {
      if (!it.wood_code || !it.length_mm || !it.width_mm || !it.thickness_mm || !it.quantity) {
        setError('Fill all required fields for each item'); return;
      }
    }
    setSaving(true); setError('');
    try {
      const payload = {
        ...form,
        items: form.items.map((it: any) => {
          const lv = parseFloat(it.length_mm);
          const mode = detectUnitMode(lv);
          return {
            ...it,
            length_mm: toMm(lv, 'length', mode),
            width_mm: toMm(parseFloat(it.width_mm), 'width', mode),
            thickness_mm: toMm(parseFloat(it.thickness_mm), 'thickness', mode),
            quantity: parseInt(it.quantity),
          };
        }),
      };
      await inventoryOrdersApi.createOrder(payload);
      onCreated(); onClose();
    } catch (e: any) {
      setError(e?.response?.data?.detail || 'Failed to create order');
    } finally { setSaving(false); }
  };

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
      <div style={{ background: '#fff', borderRadius: 10, padding: 28, width: 720, maxHeight: '90vh', overflowY: 'auto', boxShadow: '0 8px 32px rgba(0,0,0,0.18)' }}>
        <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 20 }}>New Inventory Order</div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10, marginBottom: 16 }}>
          <div>
            <label style={lbl}>Order Date *</label>
            <input style={inp} type="date" value={form.order_date} onChange={fTop('order_date')} />
          </div>
          <div>
            <label style={lbl}>Expected Delivery</label>
            <input style={inp} type="date" value={form.expected_delivery_date || ''} onChange={fTop('expected_delivery_date')} />
          </div>
          <div>
            <label style={lbl}>Supplier Ref</label>
            <input style={inp} value={form.supplier_ref || ''} onChange={fTop('supplier_ref')} placeholder="e.g. PO-2024-001" />
          </div>
        </div>
        <div style={{ marginBottom: 16 }}>
          <label style={lbl}>Notes</label>
          <input style={inp} value={form.notes || ''} onChange={fTop('notes')} />
        </div>

        <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>Line Items</div>
        {form.items.map((item: any, i: number) => {
          const cftVal = item.length_mm && item.width_mm && item.thickness_mm && item.quantity
            ? (() => {
                const lv = parseFloat(item.length_mm);
                const mode = detectUnitMode(lv);
                const l = toMm(lv, 'length', mode);
                const w = toMm(parseFloat(item.width_mm), 'width', mode);
                const t = toMm(parseFloat(item.thickness_mm), 'thickness', mode);
                return fmtCft(l, w, t, parseInt(item.quantity));
              })()
            : '-';
          return (
            <div key={i} style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: 12, marginBottom: 10 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr 1fr 1fr auto', gap: 8, alignItems: 'end' }}>
                <div>
                  <label style={lbl}>Species *</label>
                  <select style={inp} value={item.wood_code} onChange={(e) => updateItem(i, 'wood_code', e.target.value)}>
                    <option value="">Select...</option>
                    {species.map((s: any) => <option key={s.id} value={s.wood_code}>{s.wood_code} - {s.common_name}</option>)}
                  </select>
                </div>
                <div>
                  <label style={lbl}>Length * <span style={{ color: '#9ca3af', fontWeight: 400, textTransform: 'none' }}>(mm or ft)</span></label>
                  <input style={inp} type="number" value={item.length_mm} onChange={(e) => updateItem(i, 'length_mm', e.target.value)} placeholder="e.g. 1200 or 4" />
                  {item.length_mm && (() => {
                    const v = parseFloat(item.length_mm);
                    const mode = detectUnitMode(v);
                    const mm = toMm(v, 'length', mode);
                    return <div style={{ fontSize: 10, color: '#9ca3af', marginTop: 2 }}>{mode === 'FT_IN' ? `${v} ft = ${mm.toFixed(0)} mm` : `${v} mm = ${(v / 304.8).toFixed(2)} ft`}</div>;
                  })()}
                </div>
                <div>
                  <label style={lbl}>Width * <span style={{ color: '#9ca3af', fontWeight: 400, textTransform: 'none' }}>(mm or in)</span></label>
                  <input style={inp} type="number" value={item.width_mm} onChange={(e) => updateItem(i, 'width_mm', e.target.value)} placeholder="e.g. 75 or 3" />
                  {item.width_mm && item.length_mm && (() => {
                    const mode = detectUnitMode(parseFloat(item.length_mm));
                    const v = parseFloat(item.width_mm);
                    const mm = toMm(v, 'width', mode);
                    return <div style={{ fontSize: 10, color: '#9ca3af', marginTop: 2 }}>{mode === 'FT_IN' ? `${v} in = ${mm.toFixed(1)} mm` : `${v} mm = ${(v / 25.4).toFixed(2)} in`}</div>;
                  })()}
                </div>
                <div>
                  <label style={lbl}>Thickness * <span style={{ color: '#9ca3af', fontWeight: 400, textTransform: 'none' }}>(mm or in)</span></label>
                  <input style={inp} type="number" value={item.thickness_mm} onChange={(e) => updateItem(i, 'thickness_mm', e.target.value)} placeholder="e.g. 50 or 2" />
                  {item.thickness_mm && item.length_mm && (() => {
                    const mode = detectUnitMode(parseFloat(item.length_mm));
                    const v = parseFloat(item.thickness_mm);
                    const mm = toMm(v, 'thickness', mode);
                    return <div style={{ fontSize: 10, color: '#9ca3af', marginTop: 2 }}>{mode === 'FT_IN' ? `${v} in = ${mm.toFixed(1)} mm` : `${v} mm = ${(v / 25.4).toFixed(2)} in`}</div>;
                  })()}
                </div>
                <div>
                  <label style={lbl}>HT/NT</label>
                  <select style={inp} value={item.ht_nt} onChange={(e) => updateItem(i, 'ht_nt', e.target.value)}>
                    <option value="NT">NT</option>
                    <option value="HT">HT</option>
                  </select>
                </div>
                <div>
                  <label style={lbl}>Qty (pcs) *</label>
                  <input style={inp} type="number" min="1" value={item.quantity} onChange={(e) => updateItem(i, 'quantity', e.target.value)} />
                </div>
                <div style={{ paddingBottom: 2 }}>
                  <button onClick={() => removeItem(i)} style={btnDanger}>x</button>
                </div>
              </div>
              <div style={{ marginTop: 6, fontSize: 12, color: '#6b7280' }}>
                CFT preview: <strong style={{ color: '#1d4ed8' }}>{cftVal}</strong>
                {item.wood_code && item.length_mm && item.width_mm && item.thickness_mm && (
                  <span style={{ marginLeft: 12, fontFamily: 'monospace', color: '#374151' }}>
                    {(() => {
                      const lv = parseFloat(item.length_mm);
                      const mode = detectUnitMode(lv);
                      const l = Math.round(toMm(lv, 'length', mode));
                      const w = Math.round(toMm(parseFloat(item.width_mm), 'width', mode));
                      const t = Math.round(toMm(parseFloat(item.thickness_mm), 'thickness', mode));
                      return `${item.wood_code}-${String(l).padStart(4, '0')}-${String(w).padStart(3, '0')}-${String(t).padStart(3, '0')}-${item.ht_nt}`;
                    })()}
                  </span>
                )}
              </div>
            </div>
          );
        })}
        <button onClick={addItem} style={{ ...btnGhost, fontSize: 12, padding: '5px 12px', marginBottom: 16 }}>+ Add Item</button>

        {error && <div style={{ color: '#dc2626', fontSize: 12, marginBottom: 10 }}>{error}</div>}

        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button onClick={onClose} style={btnGhost}>Cancel</button>
          <button onClick={submit} disabled={saving} style={btnPrimary}>{saving ? 'Creating...' : 'Create Order'}</button>
        </div>
      </div>
    </div>
  );
}

// -- Reconcile Modal (legacy inline modal - kept for reference) ---------------
function calcCft(l: number, w: number, t: number, qty: number) {
  return (l * w * t) / 1_728_000 * qty;
}

// -- Suspense Tab helpers -----------------------------------------------------
function matCodeFromRecord(r: any) {
  return r.length_mm
    ? buildMatCode(r.wood_code, r.length_mm, r.width_mm, r.thickness_mm, r.ht_nt)
    : `${r.wood_code} / ${r.ht_nt}`;
}

// -- Resolve Modal ------------------------------------------------------------
function ResolveModal({ record, onClose, onDone }: { record: any; onClose: () => void; onDone: () => void }) {
  const orderItems: any[] = record.order_items || [];

  // All suspense-eligible rows (including primary) start with primary selected
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set([record.id]));

  const [actionType, setActionType] = useState('PARTIAL_RECEIPT');
  const [actionDate, setActionDate] = useState(new Date().toISOString().slice(0, 10));
  const [description, setDescription] = useState('');
  const [actionedBy, setActionedBy] = useState('');
  const [receivedQtys, setReceivedQtys] = useState<Record<string, string>>({ [record.id]: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // All rows that have an open suspense_id (including primary)
  const selectableItems = orderItems.filter(
    (oi) => oi.suspense_id && oi.suspense_status === 'OPEN'
  );
  const allSelectableIds = selectableItems.map((oi: any) => oi.suspense_id as string);

  const toggleItem = (suspenseId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(suspenseId)) {
        next.delete(suspenseId);
      } else {
        next.add(suspenseId);
        setReceivedQtys((p) => ({ ...p, [suspenseId]: p[suspenseId] ?? '' }));
      }
      return next;
    });
  };

  const allSelected = allSelectableIds.length > 0 && allSelectableIds.every((id) => selectedIds.has(id));
  const toggleAll = () => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      const next = new Set(allSelectableIds);
      setSelectedIds(next);
      setReceivedQtys((p) => {
        const updated = { ...p };
        allSelectableIds.forEach((id) => { if (!(id in updated)) updated[id] = ''; });
        return updated;
      });
    }
  };

  // Aggregate summary across selected items
  const selectedOrderItems = orderItems.filter(
    (oi) => oi.suspense_id && selectedIds.has(oi.suspense_id)
  );
  const primaryInItems = orderItems.find((oi: any) => oi.id === record.order_item_id);
  const allSelectedForSummary = selectedOrderItems.map((oi: any) => ({
    ordered_cft: oi.ordered_cft || 0,
    received_cft: oi.received_cft || 0,
    // positive = surplus (received more), negative = shortfall (received less)
    cft_difference: (oi.received_cft || 0) - (oi.ordered_cft || 0),
  }));
  const isMulti = selectedIds.size > 1;
  const totalOrderedCft = allSelectedForSummary.reduce((s, x) => s + x.ordered_cft, 0);
  const totalReceivedCft = allSelectedForSummary.reduce((s, x) => s + x.received_cft, 0);
  const totalShortfall = allSelectedForSummary.reduce((s, x) => s + x.cft_difference, 0);

  const getPreviewCft = (suspenseId: string, oi: any) => {
    const cftPerPc = oi?.length_mm ? (oi.length_mm * oi.width_mm * oi.thickness_mm) / 1_728_000 : null;
    const qty = parseInt(receivedQtys[suspenseId] || '0', 10) || 0;
    return cftPerPc ? cftPerPc * qty : 0;
  };
  const totalPreviewCft = Array.from(selectedIds).reduce((s, sid) => {
    const oi = orderItems.find((o: any) => o.suspense_id === sid);
    return s + (oi ? getPreviewCft(sid, oi) : 0);
  }, 0);
  const totalRemainingAfter = Math.max(0, totalShortfall - totalPreviewCft);

  const submit = async () => {
    if (!description || !actionedBy) { setError('Description and actioned-by are required'); return; }
    if (selectedIds.size === 0) { setError('Select at least one item to resolve'); return; }
    if (actionType === 'PARTIAL_RECEIPT') {
      for (const sid of Array.from(selectedIds)) {
        const qty = parseInt(receivedQtys[sid] || '0', 10);
        if (isNaN(qty) || qty <= 0) { setError('Enter a valid received quantity for all selected items'); return; }
      }
    }
    setSaving(true); setError('');
    try {
      for (const sid of Array.from(selectedIds)) {
        await inventoryOrdersApi.recordSuspenseAction(sid, {
          action_type: actionType,
          action_date: actionDate,
          description,
          actioned_by: actionedBy,
          received_quantity: actionType === 'PARTIAL_RECEIPT' ? parseInt(receivedQtys[sid]) : undefined,
        });
      }
      onDone(); onClose();
    } catch (e: any) {
      setError(e?.response?.data?.detail || 'Failed');
    } finally { setSaving(false); }
  };

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
      <div style={{ background: '#fff', borderRadius: 10, padding: 28, width: 720, maxHeight: '90vh', overflowY: 'auto', boxShadow: '0 8px 32px rgba(0,0,0,0.18)' }}>
        <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 4 }}>Resolve Suspense</div>
        <div style={{ fontSize: 12, color: '#6b7280', marginBottom: 16 }}>Order: {record.order_number}</div>

        {/* Summary panel - updates as rows are selected */}
        <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: 14, marginBottom: 14, fontSize: 13 }}>
          <div style={{ fontSize: 11, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 6 }}>
            {selectedIds.size === 0 ? 'No items selected' : !isMulti ? 'This Item' : null}
          </div>
          {!isMulti && selectedIds.size === 1 && (
            <div style={{ fontFamily: 'monospace', fontWeight: 700, color: '#1d4ed8', fontSize: 13, marginBottom: 8 }}>
              {(() => {
                const sid = Array.from(selectedIds)[0];
                const oi = orderItems.find((o: any) => o.suspense_id === sid);
                return oi ? matCodeFromRecord(oi) : matCodeFromRecord(record);
              })()}
            </div>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
            <div>
              <div style={{ fontSize: 11, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Ordered</div>
              <div style={{ fontWeight: 600 }}>{isMulti ? '-' : (selectedIds.size === 1 ? (() => { const oi = orderItems.find((o: any) => o.suspense_id === Array.from(selectedIds)[0]); return oi ? `${oi.quantity} pcs` : `${record.ordered_quantity} pcs`; })() : '-')}</div>
              <div style={{ color: '#6b7280', fontSize: 12 }}>{totalOrderedCft.toFixed(4)} CFT</div>
            </div>
            <div>
              <div style={{ fontSize: 11, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Received</div>
              <div style={{ fontWeight: 600 }}>{isMulti ? '-' : (selectedIds.size === 1 ? (() => { const oi = orderItems.find((o: any) => o.suspense_id === Array.from(selectedIds)[0]); return oi ? `${oi.received_quantity ?? '-'} pcs` : `${record.received_quantity ?? '-'} pcs`; })() : '-')}</div>
              <div style={{ color: '#6b7280', fontSize: 12 }}>{totalReceivedCft.toFixed(4)} CFT</div>
            </div>
            <div>
              <div style={{ fontSize: 11, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Net (Rec - Ord)</div>
              <div style={{ fontWeight: 700, color: totalShortfall >= 0 ? '#16a34a' : '#dc2626', fontSize: 15 }}>{totalShortfall >= 0 ? '+' : ''}{totalShortfall.toFixed(4)} CFT</div>
            </div>
          </div>
          {/* Prior actions - single item only */}
          {!isMulti && selectedIds.size === 1 && record.actions?.length > 0 && (
            <div style={{ marginTop: 12, borderTop: '1px solid #e2e8f0', paddingTop: 10 }}>
              <div style={{ fontSize: 11, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 6 }}>Prior Actions</div>
              {record.actions.map((a: any, i: number) => (
                <div key={i} style={{ fontSize: 12, marginBottom: 4, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ color: '#6b7280' }}>{a.action_date}</span>
                  <span style={{ fontWeight: 600, color: a.action_type === 'WRITE_OFF' ? '#dc2626' : '#2563eb' }}>{a.action_type}</span>
                  <span style={{ color: '#374151' }}>{a.description}</span>
                  <span style={{ color: '#9ca3af' }}>- {a.actioned_by}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Full order breakdown - checkboxes on all rows with open suspense */}
        {orderItems.length > 0 && (
          <div style={{ marginBottom: 18 }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: '#374151', marginBottom: 4 }}>
              Full Order Breakdown - {record.order_number}
            </div>
            <div style={{ fontSize: 11, color: '#6b7280', marginBottom: 6 }}>
              Check open suspense rows to resolve them together.
            </div>
            <div style={{ border: '1px solid #e2e8f0', borderRadius: 8, overflow: 'hidden' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                <thead>
                  <tr>
                    <th style={{ ...th, fontSize: 10, width: 28, textAlign: 'center' }}>
                      {allSelectableIds.length > 0 && (
                        <input
                          type="checkbox"
                          checked={allSelected}
                          onChange={toggleAll}
                          title={allSelected ? 'Deselect all' : 'Select all open suspense rows'}
                        />
                      )}
                    </th>
                    <th style={{ ...th, fontSize: 10 }}>Material</th>
                    <th style={{ ...th, fontSize: 10, textAlign: 'right' }}>Ord Qty</th>
                    <th style={{ ...th, fontSize: 10, textAlign: 'right' }}>Ord CFT</th>
                    <th style={{ ...th, fontSize: 10, textAlign: 'right' }}>Rec Qty</th>
                    <th style={{ ...th, fontSize: 10, textAlign: 'right' }}>Rec CFT</th>
                    <th style={{ ...th, fontSize: 10, textAlign: 'right' }}>Diff CFT</th>
                  </tr>
                </thead>
                <tbody>
                  {orderItems.map((oi: any, i: number) => {
                    const isAdditional = oi.ordered_cft === 0;
                    const isPrimary = oi.id === record.order_item_id;
                    const hasOpenSuspense = !!oi.suspense_id && oi.suspense_status === 'OPEN';
                    const isChecked = hasOpenSuspense && selectedIds.has(oi.suspense_id);
                    const oiCode = oi.length_mm
                      ? buildMatCode(oi.wood_code, oi.length_mm, oi.width_mm, oi.thickness_mm, oi.ht_nt)
                      : oi.wood_code;
                    const ordQty = isAdditional ? 0 : oi.quantity;
                    const ordCft = isAdditional ? 0 : (oi.ordered_cft || 0);
                    const diff = ordCft - (oi.received_cft || 0);
                    const hasDiff = Math.abs(diff) > 0.0001;
                    return (
                      <tr key={i} style={{ background: isPrimary ? '#eff6ff' : isChecked ? '#f0f9ff' : isAdditional ? '#f0fdf4' : undefined }}>
                        <td style={{ ...td, padding: '6px 8px', textAlign: 'center' }}>
                          {hasOpenSuspense ? (
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleItem(oi.suspense_id)}
                            />
                          ) : null}
                        </td>
                        <td style={{ ...td, padding: '6px 10px' }}>
                          <span style={{ fontFamily: 'monospace', fontSize: 11, color: isChecked ? '#1d4ed8' : '#374151', fontWeight: isChecked ? 700 : 400 }}>
                            {oiCode}
                          </span>
                          {isAdditional && <span style={{ marginLeft: 6, fontSize: 10, color: '#16a34a', fontWeight: 600 }}>+extra</span>}
                          {isPrimary && <span style={{ marginLeft: 6, fontSize: 10, color: '#1d4ed8', fontWeight: 600 }}>&lt;- this item</span>}
                          {oi.length_mm && (
                            <div style={{ fontSize: 9, color: '#9ca3af', marginTop: 1 }}>
                              {oi.length_mm}×{oi.width_mm}×{oi.thickness_mm}mm / {fromMm(oi.length_mm, 'length', 'FT_IN').toFixed(2)}ft×{fromMm(oi.width_mm, 'width', 'FT_IN').toFixed(2)}in×{fromMm(oi.thickness_mm, 'thickness', 'FT_IN').toFixed(2)}in
                            </div>
                          )}
                        </td>
                        <td style={{ ...td, padding: '6px 10px', textAlign: 'right', color: '#6b7280' }}>{ordQty}</td>
                        <td style={{ ...td, padding: '6px 10px', textAlign: 'right', color: '#6b7280' }}>{ordCft.toFixed(4)}</td>
                        <td style={{ ...td, padding: '6px 10px', textAlign: 'right', color: '#374151' }}>{oi.received_quantity ?? '-'}</td>
                        <td style={{ ...td, padding: '6px 10px', textAlign: 'right', color: '#374151' }}>{(oi.received_cft || 0).toFixed(4)}</td>
                        <td style={{ ...td, padding: '6px 10px', textAlign: 'right', fontWeight: 700, color: isAdditional ? '#16a34a' : hasDiff ? '#dc2626' : '#16a34a' }}>
                          {isAdditional
                            ? (oi.received_cft ? `+${(oi.received_cft).toFixed(4)}` : '-')
                            : hasDiff ? (diff > 0 ? `-${diff.toFixed(4)}` : `+${Math.abs(diff).toFixed(4)}`) : 'OK'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Action type */}
        <div style={{ marginBottom: 14 }}>
          <label style={lbl}>Resolution Type</label>
          <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
            {[
              { key: 'PARTIAL_RECEIPT', label: 'Receive Missing Stock', color: '#16a34a' },
              { key: 'ACTION_TAKEN', label: 'Mark Resolved', color: '#2563eb' },
              { key: 'WRITE_OFF', label: 'Write Off', color: '#dc2626' },
            ].map((opt) => (
              <button key={opt.key} onClick={() => setActionType(opt.key)} style={{
                padding: '6px 14px', fontSize: 12, borderRadius: 6, cursor: 'pointer', border: '1px solid',
                borderColor: actionType === opt.key ? opt.color : '#d1d5db',
                background: actionType === opt.key ? opt.color : '#fff',
                color: actionType === opt.key ? '#fff' : '#374151',
                fontWeight: actionType === opt.key ? 700 : 400,
              }}>
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Partial receipt qty inputs - one per selected suspense item */}
        {actionType === 'PARTIAL_RECEIPT' && selectedIds.size > 0 && (
          <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 8, padding: 12, marginBottom: 14 }}>
            <div style={{ fontSize: 12, color: '#166534', marginBottom: 10 }}>
              Enter the quantity being received now. It will be added to inventory immediately.
            </div>
            {Array.from(selectedIds).map((sid) => {
              const oi = orderItems.find((o: any) => o.suspense_id === sid);
              const cftPerPc = oi?.length_mm ? (oi.length_mm * oi.width_mm * oi.thickness_mm) / 1_728_000 : null;
              const qty = parseInt(receivedQtys[sid] || '0', 10) || 0;
              const previewCft = cftPerPc ? (cftPerPc * qty).toFixed(4) : null;
              const shortfall = oi ? ((oi.ordered_cft || 0) - (oi.received_cft || 0)) : 0;
              const remaining = previewCft ? Math.max(0, shortfall - parseFloat(previewCft)).toFixed(4) : null;
              const code = oi ? matCodeFromRecord(oi) : sid;
              return (
                <div key={sid} style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6, paddingBottom: 6, borderBottom: '1px solid #d1fae5', flexWrap: 'wrap' }}>
                  <span style={{ fontFamily: 'monospace', fontSize: 11, color: '#1d4ed8', flex: '1 1 160px' }}>{code}</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                    <label style={{ fontSize: 11, color: '#6b7280', whiteSpace: 'nowrap' }}>Qty (pcs) *</label>
                    <input
                      style={{ padding: '3px 6px', fontSize: 12, border: '1px solid #d1d5db', borderRadius: 4, width: 80, boxSizing: 'border-box' as const }}
                      type="number" min="1"
                      value={receivedQtys[sid] ?? ''}
                      onChange={(e) => setReceivedQtys((p) => ({ ...p, [sid]: e.target.value }))}
                      placeholder="e.g. 5" />
                  </div>
                  {previewCft && qty > 0 && (
                    <span style={{ fontSize: 11, color: '#166534', flexShrink: 0 }}>
                      +{previewCft} CFT
                      {remaining !== null && <span style={{ marginLeft: 6, color: remaining === '0.0000' ? '#16a34a' : '#d97706' }}>/ {remaining} left</span>}
                    </span>
                  )}
                </div>
              );
            })}
            {isMulti && totalPreviewCft > 0 && (
              <div style={{ fontSize: 12, fontWeight: 600, color: '#166534', marginTop: 4 }}>
                Total adding: {totalPreviewCft.toFixed(4)} CFT . Remaining: {totalRemainingAfter.toFixed(4)} CFT
                {totalRemainingAfter === 0 && ' - Fully resolved'}
              </div>
            )}
          </div>
        )}

        {actionType === 'WRITE_OFF' && (
          <div style={{ background: '#fef2f2', border: '1px solid #fca5a5', borderRadius: 8, padding: 10, marginBottom: 14, fontSize: 12, color: '#991b1b' }}>
            This will write off ALL open suspense items on this order and log{' '}
            <strong>{(record.order_open_cft_diff ?? record.cft_difference)?.toFixed(4)} CFT</strong> as SUSPENSE_WRITEOFF wastage.
          </div>
        )}

        <div>
          <label style={lbl}>Description *</label>
          <input style={inp} value={description} onChange={(e) => setDescription(e.target.value)}
            placeholder={actionType === 'PARTIAL_RECEIPT' ? 'e.g. Remaining stock delivered by supplier' : 'Explain what happened...'} />
        </div>
        <div>
          <label style={lbl}>Actioned By *</label>
          <input style={inp} value={actionedBy} onChange={(e) => setActionedBy(e.target.value)} placeholder="Name" />
        </div>
        <div>
          <label style={lbl}>Date</label>
          <input style={inp} type="date" value={actionDate} onChange={(e) => setActionDate(e.target.value)} />
        </div>

        {error && <div style={{ color: '#dc2626', fontSize: 12, marginTop: 10 }}>{error}</div>}

        <div style={{ display: 'flex', gap: 8, marginTop: 16, justifyContent: 'flex-end' }}>
          <button onClick={onClose} style={btnGhost}>Cancel</button>
          <button onClick={submit} disabled={saving} style={btnPrimary}>{saving ? 'Saving...' : 'Submit'}</button>
        </div>
      </div>
    </div>
  );
}

// -- Order Detail Panel -------------------------------------------------------
function OrderDetailPanel({ orderId, onClose }: { orderId: string; onClose: () => void }) {
  const [detail, setDetail] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    inventoryOrdersApi.getOrderDetail(orderId)
      .then(setDetail)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [orderId]);

  const ACTION_COLORS: Record<string, string> = {
    PARTIAL_RECEIPT: '#16a34a', WRITE_OFF: '#dc2626', ACTION_TAKEN: '#2563eb',
  };
  const ACTION_LABELS: Record<string, string> = {
    PARTIAL_RECEIPT: 'Received Missing Stock', WRITE_OFF: 'Written Off', ACTION_TAKEN: 'Marked Resolved',
  };

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
      <div style={{ background: '#fff', borderRadius: 10, padding: 28, width: 720, maxHeight: '88vh', overflowY: 'auto', boxShadow: '0 8px 32px rgba(0,0,0,0.18)' }}>
        {loading ? (
          <div style={{ padding: 40, textAlign: 'center', color: '#9ca3af' }}>Loading...</div>
        ) : !detail ? (
          <div style={{ padding: 40, textAlign: 'center', color: '#dc2626' }}>Failed to load order details.</div>
        ) : (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
              <div>
                <div style={{ fontSize: 16, fontWeight: 700 }}>Order {detail.order_number}</div>
                <div style={{ fontSize: 12, color: '#6b7280', marginTop: 2 }}>
                  {detail.order_date}{detail.supplier_ref ? ` . ${detail.supplier_ref}` : ''}
                </div>
              </div>
              <span style={{ padding: '3px 10px', borderRadius: 10, fontSize: 11, fontWeight: 700, color: STATUS_COLORS[detail.status] || '#374151', background: '#f3f4f6', border: '1px solid #e5e7eb' }}>
                {detail.status}
              </span>
            </div>

            <div style={{ fontSize: 12, fontWeight: 600, color: '#374151', marginBottom: 6 }}>Line Items</div>
            <div style={{ border: '1px solid #e5e7eb', borderRadius: 8, overflow: 'hidden', marginBottom: 20 }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                <thead>
                  <tr>
                    <th style={th}>Material</th>
                    <th style={{ ...th, textAlign: 'right' }}>Ordered</th>
                    <th style={{ ...th, textAlign: 'right' }}>Ord CFT</th>
                    <th style={{ ...th, textAlign: 'right' }}>Received</th>
                    <th style={{ ...th, textAlign: 'right' }}>Rec CFT</th>
                    <th style={{ ...th, textAlign: 'right' }}>Diff</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.items.map((it: any) => {
                    const isAdditional = it.notes?.startsWith('[ADDITIONAL]');
                    const matCode = buildMatCode(it.wood_code, it.length_mm, it.width_mm, it.thickness_mm, it.ht_nt);
                    const diff = (it.ordered_cft || 0) - (it.received_cft || 0);
                    const hasDiff = Math.abs(diff) > 0.0001;
                    return (
                      <tr key={it.id} style={{ background: isAdditional ? '#f0fdf4' : undefined }}>
                        <td style={{ ...td, padding: '6px 10px' }}>
                          <span style={{ fontFamily: 'monospace', fontSize: 11, color: '#1d4ed8' }}>{matCode}</span>
                          {isAdditional && <span style={{ marginLeft: 6, fontSize: 10, color: '#16a34a', fontWeight: 600 }}>+extra</span>}
                          <div style={{ fontSize: 10, color: '#9ca3af', marginTop: 2 }}>
                            {it.length_mm} × {it.width_mm} × {it.thickness_mm} mm &nbsp;/&nbsp;
                            {fromMm(it.length_mm, 'length', 'FT_IN').toFixed(2)}ft × {fromMm(it.width_mm, 'width', 'FT_IN').toFixed(2)}in × {fromMm(it.thickness_mm, 'thickness', 'FT_IN').toFixed(2)}in
                          </div>
                        </td>
                        <td style={{ ...td, padding: '6px 10px', textAlign: 'right', color: '#6b7280' }}>{it.quantity} pcs</td>
                        <td style={{ ...td, padding: '6px 10px', textAlign: 'right', color: '#6b7280' }}>{(it.ordered_cft || 0).toFixed(4)}</td>
                        <td style={{ ...td, padding: '6px 10px', textAlign: 'right' }}>{it.received_quantity ?? '-'} pcs</td>
                        <td style={{ ...td, padding: '6px 10px', textAlign: 'right' }}>{(it.received_cft || 0).toFixed(4)}</td>
                        <td style={{ ...td, padding: '6px 10px', textAlign: 'right', fontWeight: 700, color: hasDiff ? '#dc2626' : '#16a34a' }}>
                          {hasDiff ? `-${diff.toFixed(4)}` : 'OK'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {detail.suspense?.length > 0 && (
              <>
                <div style={{ fontSize: 12, fontWeight: 600, color: '#374151', marginBottom: 10 }}>Suspense & Audit Trail</div>
                {detail.suspense.map((s: any) => {
                  const matCode = s.length_mm
                    ? buildMatCode(s.wood_code, s.length_mm, s.width_mm, s.thickness_mm, s.ht_nt)
                    : `${s.wood_code} / ${s.ht_nt}`;
                  const statusStyle: React.CSSProperties = s.status === 'RESOLVED'
                    ? { color: '#16a34a', background: '#f0fdf4', border: '1px solid #bbf7d0' }
                    : s.status === 'WRITTEN_OFF'
                    ? { color: '#dc2626', background: '#fef2f2', border: '1px solid #fca5a5' }
                    : { color: '#d97706', background: '#fef3c7', border: '1px solid #fcd34d' };
                  return (
                    <div key={s.id} style={{ border: '1px solid #e5e7eb', borderRadius: 8, marginBottom: 12, overflow: 'hidden' }}>
                      <div style={{ background: '#f9fafb', padding: '10px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontFamily: 'monospace', fontSize: 12, fontWeight: 700, color: '#1d4ed8' }}>{matCode}</span>
                        <div style={{ display: 'flex', gap: 12, alignItems: 'center', fontSize: 12 }}>
                          <span style={{ color: '#6b7280' }}>Shortfall: <strong style={{ color: '#dc2626' }}>{s.cft_difference?.toFixed(4)} CFT</strong></span>
                          <span style={{ ...statusStyle, padding: '2px 8px', borderRadius: 10, fontSize: 11, fontWeight: 600 }}>{s.status}</span>
                        </div>
                      </div>
                      <div style={{ padding: '12px 14px' }}>
                        {!s.actions?.length ? (
                          <div style={{ fontSize: 12, color: '#9ca3af' }}>No actions recorded.</div>
                        ) : (
                          <div style={{ position: 'relative', paddingLeft: 18 }}>
                            <div style={{ position: 'absolute', left: 5, top: 8, bottom: 8, width: 2, background: '#e5e7eb' }} />
                            {s.actions.map((a: any, i: number) => (
                              <div key={i} style={{ position: 'relative', marginBottom: 10 }}>
                                <div style={{ position: 'absolute', left: -14, top: 3, width: 8, height: 8, borderRadius: '50%', background: ACTION_COLORS[a.action_type] || '#6b7280' }} />
                                <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 6, padding: '8px 10px', fontSize: 12 }}>
                                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3 }}>
                                    <span style={{ fontWeight: 700, color: ACTION_COLORS[a.action_type] || '#374151' }}>{ACTION_LABELS[a.action_type] || a.action_type}</span>
                                    <span style={{ fontSize: 11, color: '#9ca3af' }}>{a.action_date}</span>
                                  </div>
                                  <div style={{ color: '#374151', marginBottom: 3 }}>{a.description}</div>
                                  {a.action_type === 'PARTIAL_RECEIPT' && a.received_quantity && (
                                    <div style={{ color: '#16a34a', fontWeight: 600, fontSize: 11 }}>+{a.received_quantity} pcs . +{a.cft_added?.toFixed(4)} CFT added to inventory</div>
                                  )}
                                  {a.action_type === 'WRITE_OFF' && a.cft_added && (
                                    <div style={{ color: '#dc2626', fontWeight: 600, fontSize: 11 }}>{Math.abs(a.cft_added).toFixed(4)} CFT written off</div>
                                  )}
                                  <div style={{ fontSize: 11, color: '#9ca3af', marginTop: 2 }}>by {a.actioned_by}</div>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </>
            )}
          </>
        )}
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8 }}>
          <button onClick={onClose} style={btnGhost}>Close</button>
        </div>
      </div>
    </div>
  );
}

// -- Suspense Detail Panel ----------------------------------------------------
function SuspenseDetailPanel({ record, onClose }: { record: any; onClose: () => void }) {
  const matCode = record.length_mm
    ? buildMatCode(record.wood_code, record.length_mm, record.width_mm, record.thickness_mm, record.ht_nt)
    : `${record.wood_code} / ${record.ht_nt}`;

  const ACTION_COLORS: Record<string, string> = {
    PARTIAL_RECEIPT: '#16a34a', WRITE_OFF: '#dc2626', ACTION_TAKEN: '#2563eb',
  };
  const ACTION_LABELS: Record<string, string> = {
    PARTIAL_RECEIPT: 'Received Missing Stock', WRITE_OFF: 'Written Off', ACTION_TAKEN: 'Marked Resolved',
  };

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
      <div style={{ background: '#fff', borderRadius: 10, padding: 28, width: 620, maxHeight: '85vh', overflowY: 'auto', boxShadow: '0 8px 32px rgba(0,0,0,0.18)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
          <div>
            <div style={{ fontSize: 15, fontWeight: 700 }}>Suspense Details</div>
            <div style={{ fontSize: 12, color: '#6b7280', marginTop: 2 }}>Order: {record.order_number}</div>
          </div>
          <span style={{
            padding: '3px 10px', borderRadius: 10, fontSize: 11, fontWeight: 700,
            ...(record.status === 'RESOLVED'
              ? { color: '#16a34a', background: '#f0fdf4', border: '1px solid #bbf7d0' }
              : { color: '#dc2626', background: '#fef2f2', border: '1px solid #fca5a5' }),
          }}>
            {record.status}
          </span>
        </div>

        <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: 14, marginBottom: 16 }}>
          <div style={{ fontFamily: 'monospace', fontWeight: 700, color: '#1d4ed8', fontSize: 13, marginBottom: 10 }}>{matCode}</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, fontSize: 12 }}>
            <div>
              <div style={{ fontSize: 10, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 2 }}>Ordered</div>
              <div style={{ fontWeight: 600 }}>{record.ordered_quantity} pcs</div>
              <div style={{ color: '#6b7280' }}>{record.ordered_cft?.toFixed(4)} CFT</div>
            </div>
            <div>
              <div style={{ fontSize: 10, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 2 }}>Received</div>
              <div style={{ fontWeight: 600 }}>{record.received_quantity ?? '-'} pcs</div>
              <div style={{ color: '#6b7280' }}>{record.received_cft?.toFixed(4)} CFT</div>
            </div>
            <div>
              <div style={{ fontSize: 10, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 2 }}>Shortfall</div>
              <div style={{ fontWeight: 700, color: record.status === 'OPEN' ? '#dc2626' : '#9ca3af' }}>
                {record.cft_difference?.toFixed(4)} CFT
              </div>
              {record.status !== 'OPEN' && <div style={{ color: '#16a34a', fontSize: 11 }}>Closed</div>}
            </div>
          </div>
        </div>

        <div style={{ fontSize: 12, fontWeight: 600, color: '#374151', marginBottom: 8 }}>Audit Trail</div>
        {!record.actions?.length ? (
          <div style={{ fontSize: 12, color: '#9ca3af', padding: '12px 0' }}>No actions recorded.</div>
        ) : (
          <div style={{ position: 'relative', paddingLeft: 20 }}>
            <div style={{ position: 'absolute', left: 7, top: 8, bottom: 8, width: 2, background: '#e5e7eb' }} />
            {record.actions.map((a: any, i: number) => (
              <div key={i} style={{ position: 'relative', marginBottom: 14 }}>
                <div style={{ position: 'absolute', left: -16, top: 3, width: 10, height: 10, borderRadius: '50%', background: ACTION_COLORS[a.action_type] || '#6b7280', border: '2px solid #fff', boxShadow: '0 0 0 2px ' + (ACTION_COLORS[a.action_type] || '#6b7280') }} />
                <div style={{ background: '#f9fafb', border: '1px solid #e5e7eb', borderRadius: 7, padding: '10px 12px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                    <span style={{ fontWeight: 700, fontSize: 12, color: ACTION_COLORS[a.action_type] || '#374151' }}>{ACTION_LABELS[a.action_type] || a.action_type}</span>
                    <span style={{ fontSize: 11, color: '#9ca3af' }}>{a.action_date}</span>
                  </div>
                  <div style={{ fontSize: 12, color: '#374151', marginBottom: 4 }}>{a.description}</div>
                  {a.action_type === 'PARTIAL_RECEIPT' && a.received_quantity && (
                    <div style={{ fontSize: 11, color: '#16a34a', fontWeight: 600, marginBottom: 2 }}>+{a.received_quantity} pcs . +{a.cft_added?.toFixed(4)} CFT added to inventory</div>
                  )}
                  {a.action_type === 'WRITE_OFF' && a.cft_added && (
                    <div style={{ fontSize: 11, color: '#dc2626', fontWeight: 600, marginBottom: 2 }}>{Math.abs(a.cft_added).toFixed(4)} CFT written off</div>
                  )}
                  <div style={{ fontSize: 11, color: '#9ca3af', marginTop: 2 }}>by {a.actioned_by}</div>
                </div>
              </div>
            ))}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 16 }}>
          <button onClick={onClose} style={btnGhost}>Close</button>
        </div>
      </div>
    </div>
  );
}

// -- Suspense Tab -------------------------------------------------------------
function SuspenseTab({ filterOrderId, onClearFilter }: { filterOrderId?: { id: string; orderNumber: string } | null; onClearFilter?: () => void }) {
  const [records, setRecords] = useState<any[]>([]);
  const [totalOpen, setTotalOpen] = useState(0);
  const [resolveRecord, setResolveRecord] = useState<any>(null);
  const [detailRecord, setDetailRecord] = useState<any>(null);
  const [detailOrderId, setDetailOrderId] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [collapsedOrders, setCollapsedOrders] = useState<Set<string>>(new Set());
  const [suspenseSearch, setSuspenseSearch] = useState('');

  const load = useCallback(() => {
    inventoryOrdersApi.getSuspense(showAll ? undefined : { status: 'OPEN' }).then((d) => {
      setRecords(d.records || []);
      setTotalOpen(d.total_open_cft || 0);
    }).catch(() => {});
  }, [showAll]);

  useEffect(() => { load(); }, [load]);

  const STATUS_BADGE: Record<string, React.CSSProperties> = {
    OPEN: { color: '#d97706', background: '#fef3c7', border: '1px solid #fcd34d' },
    RESOLVED: { color: '#16a34a', background: '#f0fdf4', border: '1px solid #bbf7d0' },
    WRITTEN_OFF: { color: '#dc2626', background: '#fef2f2', border: '1px solid #fca5a5' },
  };

  const displayRecords = (() => {
    let recs = filterOrderId ? records.filter((r) => r.order_id === filterOrderId.id) : records;
    if (suspenseSearch.trim()) {
      const q = suspenseSearch.toLowerCase();
      recs = recs.filter((r) => {
        const matCode = r.length_mm
          ? `${r.wood_code}-${String(Math.round(r.length_mm)).padStart(4, '0')}-${String(Math.round(r.width_mm)).padStart(3, '0')}-${String(Math.round(r.thickness_mm)).padStart(3, '0')}-${r.ht_nt}`
          : `${r.wood_code} / ${r.ht_nt}`;
        return matCode.toLowerCase().includes(q) || (r.order_number || '').toLowerCase().includes(q);
      });
    }
    return recs;
  })();

  // Group by order
  const grouped: Record<string, { order_id: string; order_number: string; items: any[] }> = {};
  for (const r of displayRecords) {
    if (!grouped[r.order_id]) grouped[r.order_id] = { order_id: r.order_id, order_number: r.order_number, items: [] };
    grouped[r.order_id].items.push(r);
  }
  const groups = Object.values(grouped);

  const toggleCollapse = (orderId: string) => {
    setCollapsedOrders((prev) => {
      const next = new Set(prev);
      next.has(orderId) ? next.delete(orderId) : next.add(orderId);
      return next;
    });
  };

  return (
    <div>
      {filterOrderId && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12, padding: '8px 12px', background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: 8 }}>
          <span style={{ color: '#1d4ed8' }}>Filtered to order <strong>{filterOrderId.orderNumber}</strong></span>
          <button onClick={onClearFilter} style={{ ...btnGhost, padding: '2px 10px', fontSize: 11 }}>Clear filter</button>
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <button onClick={() => setShowAll(false)} style={{ padding: '3px 12px', fontSize: 12, borderRadius: 12, cursor: 'pointer', border: 'none', background: !showAll ? '#1d4ed8' : '#f3f4f6', color: !showAll ? '#fff' : '#374151' }}>Open</button>
          <button onClick={() => setShowAll(true)} style={{ padding: '3px 12px', fontSize: 12, borderRadius: 12, cursor: 'pointer', border: 'none', background: showAll ? '#1d4ed8' : '#f3f4f6', color: showAll ? '#fff' : '#374151' }}>All</button>
          <input
            type="text"
            placeholder="Search order # or material..."
            value={suspenseSearch}
            onChange={(e) => setSuspenseSearch(e.target.value)}
            style={{ padding: '4px 10px', fontSize: 12, border: '1px solid #d1d5db', borderRadius: 6, width: 220 }}
          />
        </div>
        {totalOpen > 0 && (
          <div style={{ fontSize: 12, color: '#92400e', background: '#fef3c7', border: '1px solid #fcd34d', borderRadius: 6, padding: '4px 12px' }}>
            ! {totalOpen.toFixed(4)} CFT open
          </div>
        )}
      </div>

      {groups.length === 0 ? (
        <div style={{ textAlign: 'center', padding: 32, color: '#9ca3af', fontSize: 13 }}>
          {filterOrderId ? 'No suspense items for this order' : showAll ? 'No suspense records' : 'No open suspense items'}
        </div>
      ) : groups.map((group) => {
        const isCollapsed = collapsedOrders.has(group.order_id);
        const openCount = group.items.filter((r) => r.status === 'OPEN').length;
        const totalCft = group.items.reduce((s, r) => s + (r.cft_difference || 0), 0);
        return (
          <div key={group.order_id} style={{ border: '1px solid #e5e7eb', borderRadius: 10, marginBottom: 12, overflow: 'hidden' }}>
            {/* Group header */}
            <div style={{ background: '#f9fafb', padding: '10px 14px', display: 'flex', alignItems: 'center', gap: 10, borderBottom: isCollapsed ? 'none' : '1px solid #e5e7eb' }}>
              <button
                onClick={() => toggleCollapse(group.order_id)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 13, color: '#6b7280', padding: '0 4px' }}
              >
                {isCollapsed ? '▶' : '▼'}
              </button>
              <button
                onClick={() => setDetailOrderId(group.order_id)}
                style={{ fontWeight: 700, fontFamily: 'monospace', color: '#1d4ed8', fontSize: 13, background: 'none', border: 'none', cursor: 'pointer', padding: 0, textDecoration: 'underline' }}
              >
                {group.order_number}
              </button>
              <span style={{ fontSize: 12, color: '#6b7280' }}>{group.items.length} item{group.items.length !== 1 ? 's' : ''}</span>
              {openCount > 0 && (
                <span style={{ fontSize: 11, fontWeight: 600, color: '#d97706', background: '#fef3c7', border: '1px solid #fcd34d', borderRadius: 10, padding: '1px 8px' }}>
                  {openCount} open
                </span>
              )}
              <span style={{ marginLeft: 'auto', fontSize: 12, fontWeight: 600, color: totalCft > 0.001 ? '#dc2626' : '#16a34a' }}>
                {totalCft > 0.001 ? `-${totalCft.toFixed(4)} CFT` : 'Resolved'}
              </span>
            </div>

            {/* Items table */}
            {!isCollapsed && (
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={{ ...th, fontSize: 10 }}>Material</th>
                    <th style={{ ...th, fontSize: 10, textAlign: 'right' }}>Ordered</th>
                    <th style={{ ...th, fontSize: 10, textAlign: 'right' }}>Received</th>
                    <th style={{ ...th, fontSize: 10, textAlign: 'right' }}>Diff CFT</th>
                    <th style={{ ...th, fontSize: 10 }}>Status</th>
                    <th style={{ ...th, fontSize: 10 }}></th>
                  </tr>
                </thead>
                <tbody>
                  {group.items.map((r) => {
                    const matCode = r.length_mm
                      ? `${r.wood_code}-${String(Math.round(r.length_mm)).padStart(4, '0')}-${String(Math.round(r.width_mm)).padStart(3, '0')}-${String(Math.round(r.thickness_mm)).padStart(3, '0')}-${r.ht_nt}`
                      : `${r.wood_code} / ${r.ht_nt}`;
                    const badge = STATUS_BADGE[r.status] || {};
                    return (
                      <tr key={r.id} style={{ borderTop: '1px solid #f3f4f6' }}>
                        <td style={td}><span style={{ fontFamily: 'monospace', fontSize: 12, color: '#374151' }}>{matCode}</span></td>
                        <td style={{ ...td, textAlign: 'right', color: '#6b7280' }}>
                          {r.ordered_quantity} pcs<br />
                          <span style={{ fontSize: 11 }}>{r.ordered_cft?.toFixed(4)} CFT</span>
                        </td>
                        <td style={{ ...td, textAlign: 'right', color: '#6b7280' }}>
                          {r.received_quantity ?? '-'} pcs<br />
                          <span style={{ fontSize: 11 }}>{r.received_cft?.toFixed(4)} CFT</span>
                        </td>
                        <td style={{ ...td, textAlign: 'right', fontWeight: 700, color: r.cft_difference > 0.0001 ? '#dc2626' : r.cft_difference < -0.0001 ? '#16a34a' : '#9ca3af' }}>
                          {r.cft_difference > 0.0001 ? `-${r.cft_difference?.toFixed(4)}` : r.cft_difference < -0.0001 ? `+${Math.abs(r.cft_difference)?.toFixed(4)}` : 'OK'}
                        </td>
                        <td style={td}>
                          <span style={{ ...badge, padding: '2px 8px', borderRadius: 10, fontSize: 11, fontWeight: 600 }}>{r.status}</span>
                        </td>
                        <td style={td}>
                          {r.status === 'OPEN' && (
                            <button onClick={() => setResolveRecord(r)} style={btnEdit}>Resolve</button>
                          )}
                          {r.status !== 'OPEN' && (
                            <button onClick={() => setDetailRecord(r)} style={{ ...btnGhost, padding: '3px 10px', fontSize: 11 }}>View Details</button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        );
      })}

      {resolveRecord && (
        <ResolveModal record={resolveRecord} onClose={() => setResolveRecord(null)} onDone={load} />
      )}
      {detailRecord && (
        <SuspenseDetailPanel record={detailRecord} onClose={() => setDetailRecord(null)} />
      )}
      {detailOrderId && (
        <OrderDetailPanel orderId={detailOrderId} onClose={() => setDetailOrderId(null)} />
      )}
    </div>
  );
}

// -- Main Page ----------------------------------------------------------------
const TABS = [
  { key: 'orders', label: 'Orders' },
  { key: 'suspense', label: 'Suspense' },
];

export function InventoryOrdersPage() {
  const [tab, setTab] = useState('orders');
  const [suspenseOrderFilter, setSuspenseOrderFilter] = useState<{ id: string; orderNumber: string } | null>(null);
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [reconcileOrder, setReconcileOrder] = useState<any>(null);
  const [filterStatus, setFilterStatus] = useState('');
  const [species, setSpecies] = useState<Species[]>([]);
  const [detailOrderId, setDetailOrderId] = useState<string | null>(null);
  const [orderSearch, setOrderSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  useEffect(() => { speciesApi.getSpecies().then(setSpecies).catch(() => {}); }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await inventoryOrdersApi.getOrders(filterStatus || undefined);
      setOrders(data);
    } finally { setLoading(false); }
  }, [filterStatus]);

  useEffect(() => { if (tab === 'orders') load(); }, [load, tab]);

  const goToSuspense = (orderId: string, orderNumber: string) => {
    setSuspenseOrderFilter({ id: orderId, orderNumber });
    setTab('suspense');
  };

  const updateStatus = async (id: string, status: string) => {
    await inventoryOrdersApi.updateStatus(id, status);
    load();
  };

  const deleteOrder = async (id: string) => {
    if (!window.confirm('Delete this order?')) return;
    await inventoryOrdersApi.deleteOrder(id);
    load();
  };

  const handleCreateOrder = async (payload: CreateOrderPayload) => {
    await inventoryOrdersApi.createOrder(payload);
    setShowCreate(false);
    load();
  };

  return (
    <div style={{ padding: 24 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700 }}>Inventory Orders</h1>
        {tab === 'orders' && !showCreate && !reconcileOrder && (
          <button onClick={() => setShowCreate(true)} style={btnPrimary}>+ New Order</button>
        )}
      </div>

      <div style={{ display: 'flex', gap: 4, borderBottom: '2px solid #e5e7eb', marginBottom: 20 }}>
        {TABS.map((t) => (
          <button key={t.key} onClick={() => { setTab(t.key); if (t.key === 'orders') setSuspenseOrderFilter(null); }} style={{
            padding: '8px 16px', fontSize: 13, border: 'none', cursor: 'pointer', borderRadius: '6px 6px 0 0',
            background: tab === t.key ? '#fff' : 'transparent',
            color: tab === t.key ? '#1d4ed8' : '#6b7280',
            fontWeight: tab === t.key ? 700 : 400,
            borderBottom: tab === t.key ? '2px solid #1d4ed8' : '2px solid transparent',
            marginBottom: -2,
          }}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'orders' && (
        <>
          {showCreate && (
            <OrderGrid
              species={species}
              onSubmit={handleCreateOrder}
              onCancel={() => setShowCreate(false)}
            />
          )}

          {reconcileOrder && (
            <ReconcileGrid
              order={reconcileOrder}
              species={species}
              onDone={() => { setReconcileOrder(null); load(); }}
              onCancel={() => setReconcileOrder(null)}
            />
          )}

          {!showCreate && !reconcileOrder && (
            <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 10, overflow: 'hidden' }}>
              <div style={{ padding: '12px 16px', borderBottom: '1px solid #e5e7eb', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12, color: '#6b7280' }}>Status:</span>
                {['', 'DRAFT', 'ORDERED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CANCELLED'].map((s) => (
                  <button key={s} onClick={() => setFilterStatus(s)} style={{
                    padding: '3px 10px', fontSize: 11, borderRadius: 12, cursor: 'pointer',
                    background: filterStatus === s ? '#1d4ed8' : '#f3f4f6',
                    color: filterStatus === s ? '#fff' : '#374151',
                    border: 'none',
                  }}>
                    {s || 'All'}
                  </button>
                ))}
                <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <input
                    type="text"
                    placeholder="Search order # or ref..."
                    value={orderSearch}
                    onChange={(e) => setOrderSearch(e.target.value)}
                    style={{ padding: '4px 10px', fontSize: 12, border: '1px solid #d1d5db', borderRadius: 6, width: 200 }}
                  />
                  <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)}
                    style={{ padding: '4px 8px', fontSize: 12, border: '1px solid #d1d5db', borderRadius: 6 }} title="From date" />
                  <span style={{ fontSize: 11, color: '#9ca3af' }}>–</span>
                  <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)}
                    style={{ padding: '4px 8px', fontSize: 12, border: '1px solid #d1d5db', borderRadius: 6 }} title="To date" />
                  {(orderSearch || dateFrom || dateTo) && (
                    <button onClick={() => { setOrderSearch(''); setDateFrom(''); setDateTo(''); }} style={{ fontSize: 11, color: '#6b7280', background: 'none', border: 'none', cursor: 'pointer', textDecoration: 'underline' }}>Clear</button>
                  )}
                </div>
              </div>

              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={th}>Order #</th>
                    <th style={th}>Date</th>
                    <th style={th}>Expected Delivery</th>
                    <th style={th}>Supplier Ref</th>
                    <th style={th}>Items</th>
                    <th style={th}>Status</th>
                    <th style={th}></th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr><td colSpan={7} style={{ textAlign: 'center', padding: 32, color: '#9ca3af' }}>Loading...</td></tr>
                  ) : orders.length === 0 ? (
                    <tr><td colSpan={7} style={{ textAlign: 'center', padding: 32, color: '#9ca3af', fontSize: 13 }}>No orders found</td></tr>
                  ) : (() => {
                    const filtered = orders.filter((o) => {
                      const q = orderSearch.toLowerCase();
                      const matchSearch = !q || (o.order_number || '').toLowerCase().includes(q) || (o.supplier_ref || '').toLowerCase().includes(q);
                      const matchFrom = !dateFrom || o.order_date >= dateFrom;
                      const matchTo = !dateTo || o.order_date <= dateTo;
                      return matchSearch && matchFrom && matchTo;
                    });
                    if (filtered.length === 0) return <tr><td colSpan={7} style={{ textAlign: 'center', padding: 32, color: '#9ca3af', fontSize: 13 }}>No matching orders</td></tr>;
                    return filtered.map((o) => (
                    <tr key={o.id}>
                      <td style={td}>
                        <button
                          onClick={() => setDetailOrderId(o.id)}
                          style={{ fontWeight: 700, fontFamily: 'monospace', color: '#1d4ed8', background: 'none', border: 'none', cursor: 'pointer', padding: 0, fontSize: 13, textDecoration: 'underline' }}
                        >
                          {o.order_number}
                        </button>
                      </td>
                      <td style={td}>{o.order_date}</td>
                      <td style={{ ...td, color: '#6b7280' }}>{o.expected_delivery_date || '-'}</td>
                      <td style={{ ...td, color: '#9ca3af' }}>{o.supplier_ref || '-'}</td>
                      <td style={td}>{o.item_count}</td>
                      <td style={td}>
                        <span style={{ color: STATUS_COLORS[o.status] || '#374151', fontWeight: 600, fontSize: 12 }}>{o.status}</span>
                      </td>
                      <td style={{ ...td, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {o.status === 'DRAFT' && (
                          <button onClick={() => updateStatus(o.id, 'ORDERED')} style={btnEdit}>Mark Ordered</button>
                        )}
                        {o.status === 'ORDERED' && (
                          <button onClick={() => setReconcileOrder(o)} style={{ ...btnEdit, background: '#f0fdf4', color: '#16a34a', borderColor: '#bbf7d0' }}>Reconcile</button>
                        )}
                        {o.status === 'PARTIALLY_RECEIVED' && (
                          <button onClick={() => goToSuspense(o.id, o.order_number)} style={{ ...btnEdit, background: '#fef3c7', color: '#92400e', borderColor: '#fcd34d' }}>
                            ! View Suspense
                          </button>
                        )}
                        {['RECEIVED', 'CANCELLED'].includes(o.status) && (
                          <button onClick={() => setDetailOrderId(o.id)} style={{ ...btnGhost, padding: '3px 10px', fontSize: 11 }}>View Details</button>
                        )}
                        {['DRAFT'].includes(o.status) && (
                          <button onClick={() => deleteOrder(o.id)} style={btnDanger}>Delete</button>
                        )}
                        {o.status === 'ORDERED' && (
                          <button onClick={() => updateStatus(o.id, 'CANCELLED')} style={btnDanger}>Cancel</button>
                        )}
                      </td>
                    </tr>
                  ));
                  })()}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {tab === 'suspense' && (
        <SuspenseTab
          filterOrderId={suspenseOrderFilter}
          onClearFilter={() => setSuspenseOrderFilter(null)}
        />
      )}

      {detailOrderId && (
        <OrderDetailPanel orderId={detailOrderId} onClose={() => setDetailOrderId(null)} />
      )}
    </div>
  );
}
