import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  OrderRow, Species, CreateOrderPayload,
  ORDER_COLUMNS, computeCft, buildMatCode,
  parseClipboard, validateRows, downloadTemplate,
  getVisibleRows, rawToOrderRow, emptyOrderRow, isEmptyRow,
  UnitMode, toMm, dimLabel, dimPlaceholder, detectUnitMode,
} from '../utils/orderGrid';
import { SpreadsheetUpload } from './SpreadsheetUpload';

interface OrderGridProps {
  species: Species[];
  onSubmit: (order: CreateOrderPayload) => Promise<void>;
  onCancel: () => void;
  submitLabel?: string;
  hideHeader?: boolean;
}

const COL_ORDER = ['wood_code', 'length_mm', 'width_mm', 'thickness_mm', 'ht_nt', 'quantity', 'notes'];
const ROW_HEIGHT = 36;
const VIRTUAL_THRESHOLD = 50;
const CONTAINER_HEIGHT = 420;

const inp: React.CSSProperties = {
  width: '100%', padding: '4px 6px', fontSize: 12, border: '1px solid #d1d5db',
  borderRadius: 4, boxSizing: 'border-box', background: 'transparent',
};
const inpErr: React.CSSProperties = { ...inp, border: '1px solid #dc2626', background: '#fef2f2' };
const th: React.CSSProperties = {
  padding: '7px 8px', fontSize: 11, color: '#6b7280', fontWeight: 600,
  textTransform: 'uppercase', letterSpacing: '0.04em', background: '#f9fafb',
  borderBottom: '1px solid #e5e7eb', whiteSpace: 'nowrap', textAlign: 'left',
};
const lbl: React.CSSProperties = { display: 'block', fontSize: 11, color: '#6b7280', marginBottom: 3, textTransform: 'uppercase', letterSpacing: '0.04em' };

export function OrderGrid({ species, onSubmit, onCancel, submitLabel = 'Create Order', hideHeader = false }: OrderGridProps) {
  const [rows, setRows] = useState<OrderRow[]>([emptyOrderRow()]);
  const [focusCell, setFocusCell] = useState<{ rowIdx: number; colKey: string } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [scrollTop, setScrollTop] = useState(0);
  const [pasteWarning, setPasteWarning] = useState('');
  const [unitMode, setUnitMode] = useState<UnitMode>('MM');

  // Order header fields
  const [orderDate, setOrderDate] = useState(new Date().toISOString().slice(0, 10));
  const [expectedDelivery, setExpectedDelivery] = useState('');
  const [supplierRef, setSupplierRef] = useState('');
  const [orderNotes, setOrderNotes] = useState('');

  const scrollRef = useRef<HTMLDivElement>(null);
  const cellRefs = useRef<Record<string, HTMLElement | null>>({});
  const speciesSet = new Set(species.map((s) => s.wood_code));

  // Focus management
  useEffect(() => {
    if (!focusCell) return;
    const key = `${focusCell.rowIdx}:${focusCell.colKey}`;
    const el = cellRefs.current[key];
    if (el) {
      el.focus();
      // Scroll into view for virtual scroll
      if (rows.length > VIRTUAL_THRESHOLD && scrollRef.current) {
        const targetTop = focusCell.rowIdx * ROW_HEIGHT;
        const { scrollTop: st } = scrollRef.current;
        if (targetTop < st) scrollRef.current.scrollTop = targetTop;
        else if (targetTop + ROW_HEIGHT > st + CONTAINER_HEIGHT)
          scrollRef.current.scrollTop = targetTop + ROW_HEIGHT - CONTAINER_HEIGHT;
      }
    }
  }, [focusCell, rows.length]);

  const addRow = useCallback(() => {
    setRows((prev) => [...prev, emptyOrderRow()]);
  }, []);

  const updateRow = useCallback((idx: number, key: string, value: string) => {
    setRows((prev) => prev.map((r, i) => i === idx ? { ...r, [key]: value } : r));
    // Clear error on edit
    setErrors((prev) => {
      const next = { ...prev };
      delete next[`${idx}:${key}`];
      return next;
    });
  }, []);

  const removeRow = useCallback((idx: number) => {
    setRows((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      return next.length === 0 ? [emptyOrderRow()] : next;
    });
  }, []);

  const handleKeyDown = useCallback((e: React.KeyboardEvent, rowIdx: number, colKey: string) => {
    const colIdx = COL_ORDER.indexOf(colKey);
    let nextRow = rowIdx;
    let nextCol = colIdx;

    if (e.key === 'Tab') {
      e.preventDefault();
      if (e.shiftKey) {
        nextCol = colIdx - 1;
        if (nextCol < 0) { nextCol = COL_ORDER.length - 1; nextRow = rowIdx - 1; }
      } else {
        nextCol = colIdx + 1;
        if (nextCol >= COL_ORDER.length) {
          nextCol = 0; nextRow = rowIdx + 1;
          if (nextRow >= rows.length) { addRow(); }
        }
      }
      setFocusCell({ rowIdx: Math.max(0, nextRow), colKey: COL_ORDER[nextCol] });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      nextRow = rowIdx + 1;
      if (nextRow >= rows.length) addRow();
      setFocusCell({ rowIdx: nextRow, colKey: colKey });
    } else if (e.key === 'ArrowDown') {
      setFocusCell({ rowIdx: Math.min(rowIdx + 1, rows.length - 1), colKey });
    } else if (e.key === 'ArrowUp') {
      setFocusCell({ rowIdx: Math.max(rowIdx - 1, 0), colKey });
    }
  }, [rows.length, addRow]);

  const handlePaste = useCallback((e: React.ClipboardEvent) => {
    const text = e.clipboardData.getData('text/plain');
    if (!text.includes('\t') && !text.includes('\n')) return; // single cell paste, let default handle
    e.preventDefault();
    setPasteWarning('');
    const parsed = parseClipboard(text, ORDER_COLUMNS);
    if (parsed.length === 0) {
      setPasteWarning('Could not parse clipboard — check column order: species, length_mm, width_mm, thickness_mm, ht_nt, quantity, notes');
      return;
    }
    const newRows = parsed.map(rawToOrderRow);
    setRows((prev) => {
      const nonEmpty = prev.filter((r) => !isEmptyRow(r));
      return [...nonEmpty, ...newRows];
    });
  }, []);

  const handleUploadRows = useCallback((rawRows: any[]) => {
    const newRows = rawRows.map(rawToOrderRow);
    setRows((prev) => {
      const nonEmpty = prev.filter((r) => !isEmptyRow(r));
      return [...nonEmpty, ...newRows];
    });
  }, []);

  const handleSubmit = async () => {
    const nonEmpty = rows.filter((r) => !isEmptyRow(r));
    if (nonEmpty.length === 0) { setSubmitError('Add at least one item'); return; }
    const { valid, errors: errs } = validateRows(nonEmpty, speciesSet);
    if (!valid) { setErrors(errs); setSubmitError('Fix the highlighted errors before submitting'); return; }

    setSubmitting(true); setSubmitError('');
    try {
      const payload: CreateOrderPayload = {
        order_date: orderDate,
        expected_delivery_date: expectedDelivery || undefined,
        supplier_ref: supplierRef || undefined,
        notes: orderNotes || undefined,
        items: nonEmpty.map((r) => {
          // Auto-detect per row: length < 25 → FT_IN, else use toggle
          const lRaw = parseFloat(r.length_mm);
          const rowMode: UnitMode = lRaw > 0 ? detectUnitMode(lRaw) : unitMode;
          const l_mm = toMm(lRaw, 'length', rowMode);
          const w_mm = toMm(parseFloat(r.width_mm), 'width', rowMode);
          const t_mm = toMm(parseFloat(r.thickness_mm), 'thickness', rowMode);
          return {
            wood_code: r.wood_code,
            length_mm: l_mm,
            width_mm: w_mm,
            thickness_mm: t_mm,
            ht_nt: r.ht_nt,
            quantity: parseInt(r.quantity, 10),
            notes: r.notes || undefined,
          };
        }),
      };
      await onSubmit(payload);
    } catch (err: any) {
      setSubmitError(err?.response?.data?.detail || 'Failed to create order');
    } finally {
      setSubmitting(false);
    }
  };

  // Virtual scroll
  const useVirtual = rows.length > VIRTUAL_THRESHOLD;
  const { startIdx, endIdx, offsetY } = useVirtual
    ? getVisibleRows(rows.length, scrollTop, ROW_HEIGHT, CONTAINER_HEIGHT)
    : { startIdx: 0, endIdx: rows.length - 1, offsetY: 0 };

  const visibleRows = rows.slice(startIdx, endIdx + 1);

  const renderCell = (row: OrderRow, rowIdx: number, colKey: string) => {
    const absIdx = startIdx + (useVirtual ? visibleRows.indexOf(row) : rowIdx);
    const errKey = `${absIdx}:${colKey}`;
    const hasErr = !!errors[errKey];
    const style = hasErr ? inpErr : inp;
    const refKey = `${absIdx}:${colKey}`;

    if (colKey === 'wood_code') {
      const isUnknown = row.wood_code && !speciesSet.has(row.wood_code);
      return (
        <select
          ref={(el) => { cellRefs.current[refKey] = el; }}
          style={{ ...style, border: hasErr ? '1px solid #dc2626' : isUnknown ? '1px solid #d97706' : '1px solid #d1d5db', background: isUnknown ? '#fffbeb' : hasErr ? '#fef2f2' : 'transparent' }}
          value={row.wood_code}
          onChange={(e) => updateRow(absIdx, 'wood_code', e.target.value)}
          onKeyDown={(e) => handleKeyDown(e, absIdx, colKey)}
          onFocus={() => setFocusCell({ rowIdx: absIdx, colKey })}
        >
          <option value="">—</option>
          {species.map((s) => <option key={s.id} value={s.wood_code}>{s.wood_code} — {s.common_name}</option>)}
        </select>
      );
    }

    if (colKey === 'ht_nt') {
      return (
        <select
          ref={(el) => { cellRefs.current[refKey] = el; }}
          style={style}
          value={row.ht_nt}
          onChange={(e) => updateRow(absIdx, 'ht_nt', e.target.value)}
          onKeyDown={(e) => handleKeyDown(e, absIdx, colKey)}
          onFocus={() => setFocusCell({ rowIdx: absIdx, colKey })}
        >
          <option value="NT">NT</option>
          <option value="HT">HT</option>
        </select>
      );
    }

    const isNum = ['length_mm', 'width_mm', 'thickness_mm', 'quantity'].includes(colKey);
    const dimKey = colKey === 'length_mm' ? 'length' : colKey === 'width_mm' ? 'width' : colKey === 'thickness_mm' ? 'thickness' : null;
    return (
      <input
        ref={(el) => { cellRefs.current[refKey] = el; }}
        style={style}
        type={isNum ? 'number' : 'text'}
        min={isNum ? (colKey === 'quantity' ? 1 : 0.1) : undefined}
        step={colKey === 'quantity' ? 1 : 'any'}
        value={(row as any)[colKey]}
        onChange={(e) => updateRow(absIdx, colKey, e.target.value)}
        onKeyDown={(e) => handleKeyDown(e, absIdx, colKey)}
        onFocus={() => setFocusCell({ rowIdx: absIdx, colKey })}
        onBlur={colKey === 'length_mm' ? (e) => {
          const v = parseFloat(e.target.value);
          if (v > 0) setUnitMode(detectUnitMode(v));
        } : undefined}
        placeholder={dimKey ? dimPlaceholder(dimKey as 'length' | 'width' | 'thickness', unitMode) : colKey === 'notes' ? 'optional' : ''}
      />
    );
  };

  return (
    <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 10, padding: 20, marginBottom: 20 }}>
      {!hideHeader && <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 16 }}>New Inventory Order</div>}

      {/* Order header */}
      {!hideHeader && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 2fr', gap: 10, marginBottom: 16 }}>
          <div>
            <label style={lbl}>Order Date *</label>
            <input style={{ ...inp, border: '1px solid #d1d5db' }} type="date" value={orderDate} onChange={(e) => setOrderDate(e.target.value)} />
          </div>
          <div>
            <label style={lbl}>Expected Delivery</label>
            <input style={{ ...inp, border: '1px solid #d1d5db' }} type="date" value={expectedDelivery} onChange={(e) => setExpectedDelivery(e.target.value)} />
          </div>
          <div>
            <label style={lbl}>Supplier Ref</label>
            <input style={{ ...inp, border: '1px solid #d1d5db' }} value={supplierRef} onChange={(e) => setSupplierRef(e.target.value)} placeholder="e.g. PO-2024-001" />
          </div>
          <div>
            <label style={lbl}>Notes</label>
            <input style={{ ...inp, border: '1px solid #d1d5db' }} value={orderNotes} onChange={(e) => setOrderNotes(e.target.value)} />
          </div>
        </div>
      )}

      {/* Toolbar */}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 12, color: '#6b7280', fontWeight: 600 }}>Line Items ({rows.filter((r) => !isEmptyRow(r)).length})</span>
        <SpreadsheetUpload columns={ORDER_COLUMNS} onRows={handleUploadRows} />
        <button
          onClick={() => downloadTemplate('order_template', ORDER_COLUMNS.map((c) => c.key))}
          style={{ padding: '5px 12px', fontSize: 12, background: '#f3f4f6', color: '#374151', border: '1px solid #d1d5db', borderRadius: 6, cursor: 'pointer' }}
        >
          ⬇ Download Template
        </button>
        <button onClick={addRow} style={{ padding: '5px 12px', fontSize: 12, background: '#f0fdf4', color: '#16a34a', border: '1px solid #bbf7d0', borderRadius: 6, cursor: 'pointer' }}>
          + Add Row
        </button>
        {/* Unit mode toggle */}
        <div style={{ display: 'flex', gap: 0, border: '1px solid #d1d5db', borderRadius: 6, overflow: 'hidden', marginLeft: 'auto' }}>
          {(['MM', 'FT_IN'] as UnitMode[]).map((mode) => (
            <button key={mode} onClick={() => setUnitMode(mode)} style={{
              padding: '4px 12px', fontSize: 11, cursor: 'pointer', border: 'none',
              background: unitMode === mode ? '#1d4ed8' : '#f3f4f6',
              color: unitMode === mode ? '#fff' : '#374151',
              fontWeight: unitMode === mode ? 700 : 400,
            }}>
              {mode === 'MM' ? 'MM' : 'Ft / In'}
            </button>
          ))}
        </div>
      </div>

      {pasteWarning && (
        <div style={{ fontSize: 11, color: '#d97706', background: '#fffbeb', border: '1px solid #fcd34d', borderRadius: 6, padding: '6px 10px', marginBottom: 8 }}>
          ⚠ {pasteWarning}
        </div>
      )}

      {/* Grid */}
      <div
        ref={scrollRef}
        onPaste={handlePaste}
        onScroll={(e) => setScrollTop((e.target as HTMLDivElement).scrollTop)}
        style={{
          overflowY: useVirtual ? 'auto' : 'visible',
          maxHeight: useVirtual ? CONTAINER_HEIGHT : undefined,
          border: '1px solid #e5e7eb',
          borderRadius: 6,
          position: 'relative',
        }}
      >
        <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
          <colgroup>
            <col style={{ width: 130 }} />
            <col style={{ width: 90 }} />
            <col style={{ width: 80 }} />
            <col style={{ width: 90 }} />
            <col style={{ width: 70 }} />
            <col style={{ width: 70 }} />
            <col style={{ width: 'auto' }} />
            <col style={{ width: 110 }} />
            <col style={{ width: 110 }} />
            <col style={{ width: 32 }} />
          </colgroup>
          <thead style={{ position: 'sticky', top: 0, zIndex: 2 }}>
            <tr>
              <th style={th}>Species *</th>
              <th style={th}>{dimLabel('length', unitMode)} *</th>
              <th style={th}>{dimLabel('width', unitMode)} *</th>
              <th style={th}>{dimLabel('thickness', unitMode)} *</th>
              <th style={th}>HT/NT</th>
              <th style={th}>Qty *</th>
              <th style={th}>Notes</th>
              <th style={{ ...th, textAlign: 'right' }}>CFT</th>
              <th style={th}>Mat Code (MM)</th>
              <th style={th}></th>
            </tr>
          </thead>
          <tbody>
            {useVirtual && offsetY > 0 && (
              <tr style={{ height: offsetY }}><td colSpan={10} /></tr>
            )}
            {visibleRows.map((row, visIdx) => {
              const absIdx = startIdx + visIdx;
              const lRaw = parseFloat(row.length_mm);
              const wRaw = parseFloat(row.width_mm);
              const tRaw = parseFloat(row.thickness_mm);
              const q = parseInt(row.quantity, 10);
              // Auto-detect per row: if length is entered and < 25, treat as FT_IN regardless of toggle
              const rowMode: UnitMode = lRaw > 0 ? detectUnitMode(lRaw) : unitMode;
              // Convert to MM for CFT and mat code preview
              const l = lRaw > 0 ? toMm(lRaw, 'length', rowMode) : 0;
              const w = wRaw > 0 ? toMm(wRaw, 'width', rowMode) : 0;
              const t = tRaw > 0 ? toMm(tRaw, 'thickness', rowMode) : 0;
              const cft = l > 0 && w > 0 && t > 0 && q > 0 ? computeCft(l, w, t, q) : null;
              const matCode = row.wood_code && l > 0 && w > 0 && t > 0
                ? buildMatCode(row.wood_code, l, w, t, row.ht_nt)
                : null;
              // Dual-unit hint for length
              const lHint = lRaw > 0 ? (rowMode === 'FT_IN' ? `= ${l.toFixed(0)} mm` : `= ${(lRaw / 304.8).toFixed(2)} ft`) : null;
              const isFocused = focusCell?.rowIdx === absIdx;

              return (
                <tr key={row._id} style={{ background: isFocused ? '#f0f9ff' : absIdx % 2 === 0 ? '#fff' : '#fafafa', height: ROW_HEIGHT }}>
                  <td style={{ padding: '2px 4px' }}>{renderCell(row, absIdx, 'wood_code')}</td>
                  <td style={{ padding: '2px 4px' }}>
                    {renderCell(row, absIdx, 'length_mm')}
                    {lHint && <div style={{ fontSize: 9, color: '#9ca3af', marginTop: 1, paddingLeft: 2 }}>{lHint}</div>}
                  </td>
                  <td style={{ padding: '2px 4px' }}>{renderCell(row, absIdx, 'width_mm')}</td>
                  <td style={{ padding: '2px 4px' }}>{renderCell(row, absIdx, 'thickness_mm')}</td>
                  <td style={{ padding: '2px 4px' }}>{renderCell(row, absIdx, 'ht_nt')}</td>
                  <td style={{ padding: '2px 4px' }}>{renderCell(row, absIdx, 'quantity')}</td>
                  <td style={{ padding: '2px 4px' }}>{renderCell(row, absIdx, 'notes')}</td>
                  <td style={{ padding: '2px 8px', textAlign: 'right', fontSize: 11, color: '#1d4ed8', fontWeight: 600, whiteSpace: 'nowrap' }}>
                    {cft !== null ? cft.toFixed(4) : '—'}
                  </td>
                  <td style={{ padding: '2px 4px', fontSize: 10, fontFamily: 'monospace', color: '#374151', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {matCode || '—'}
                  </td>
                  <td style={{ padding: '2px 4px', textAlign: 'center' }}>
                    <button
                      onClick={() => removeRow(absIdx)}
                      style={{ padding: '1px 6px', fontSize: 11, background: 'none', color: '#9ca3af', border: 'none', cursor: 'pointer', borderRadius: 3 }}
                      title="Remove row"
                    >✕</button>
                  </td>
                </tr>
              );
            })}
            {useVirtual && rows.length > endIdx + 1 && (
              <tr style={{ height: (rows.length - endIdx - 1) * ROW_HEIGHT }}><td colSpan={10} /></tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Summary */}
      {rows.filter((r) => !isEmptyRow(r)).length > 0 && (
        <div style={{ fontSize: 12, color: '#6b7280', marginTop: 6, textAlign: 'right' }}>
          Total CFT:{' '}
          <strong style={{ color: '#1d4ed8' }}>
            {rows.filter((r) => !isEmptyRow(r)).reduce((sum, r) => {
              const lRaw = parseFloat(r.length_mm), wRaw = parseFloat(r.width_mm), tRaw = parseFloat(r.thickness_mm), q = parseInt(r.quantity, 10);
              const rowMode: UnitMode = lRaw > 0 ? detectUnitMode(lRaw) : unitMode;
              const l = lRaw > 0 ? toMm(lRaw, 'length', rowMode) : 0;
              const w = wRaw > 0 ? toMm(wRaw, 'width', rowMode) : 0;
              const t = tRaw > 0 ? toMm(tRaw, 'thickness', rowMode) : 0;
              return sum + (l > 0 && w > 0 && t > 0 && q > 0 ? computeCft(l, w, t, q) : 0);
            }, 0).toFixed(4)}
          </strong>
        </div>
      )}

      {submitError && (
        <div style={{ color: '#dc2626', fontSize: 12, marginTop: 8 }}>{submitError}</div>
      )}

      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 14 }}>
        <button onClick={onCancel} style={{ padding: '7px 16px', fontSize: 13, background: '#f3f4f6', color: '#374151', border: '1px solid #d1d5db', borderRadius: 6, cursor: 'pointer' }}>
          Cancel
        </button>
        <button onClick={handleSubmit} disabled={submitting} style={{ padding: '7px 16px', fontSize: 13, background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer' }}>
          {submitting ? 'Creating…' : submitLabel}
        </button>
      </div>
    </div>
  );
}
