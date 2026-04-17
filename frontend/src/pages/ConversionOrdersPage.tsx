import React, { useEffect, useState, useCallback } from 'react';
import { conversionApi, inventoryApi } from '../api/client';

const STATUSES = ['ALL', 'OPEN', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'] as const;

const STATUS_STYLE: Record<string, { bg: string; color: string }> = {
  OPEN: { bg: '#dbeafe', color: '#2563eb' },
  IN_PROGRESS: { bg: '#fef9c3', color: '#ca8a04' },
  COMPLETED: { bg: '#dcfce7', color: '#16a34a' },
  CANCELLED: { bg: '#fee2e2', color: '#dc2626' },
};

const CLASSIFICATION_STYLE: Record<string, { icon: string; bg: string; color: string }> = {
  BOM_SIZE: { icon: '🟢', bg: '#dcfce7', color: '#15803d' },
  MATERIAL: { icon: '🟡', bg: '#fef9c3', color: '#92400e' },
  RAW: { icon: '🔵', bg: '#dbeafe', color: '#1d4ed8' },
  SCRAP: { icon: '🔴', bg: '#fee2e2', color: '#dc2626' },
};

const OP_COLOR: Record<string, string> = {
  HT: '#d97706', HEAT_TREAT: '#d97706', CUT_LENGTH: '#2563eb', CUT_WIDTH: '#7c3aed',
  CUT_THICKNESS: '#0891b2', PLANE: '#16a34a',
};

const th: React.CSSProperties = { textAlign: 'left', padding: '8px 12px', fontSize: 11, color: '#6b7280', fontWeight: 600, textTransform: 'uppercase', background: '#f9fafb', borderBottom: '1px solid #e5e7eb' };
const td: React.CSSProperties = { padding: '8px 12px', fontSize: 13, borderBottom: '1px solid #f3f4f6' };
const cardStyle: React.CSSProperties = { background: '#fff', border: '1px solid #e5e7eb', borderRadius: 8, padding: 16, marginBottom: 16 };

function Badge({ status }: { status: string }) {
  const s = STATUS_STYLE[status] || STATUS_STYLE.OPEN;
  return <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 10, background: s.bg, color: s.color, fontWeight: 600 }}>{status}</span>;
}

function ClassBadge({ classification }: { classification: string }) {
  const c = CLASSIFICATION_STYLE[classification] || CLASSIFICATION_STYLE.SCRAP;
  return <span style={{ fontSize: 10, padding: '2px 7px', borderRadius: 10, background: c.bg, color: c.color, fontWeight: 600 }}>{c.icon} {classification}</span>;
}

// ── Helper Functions ───────────────────────────────────────────────────────

export function computeRowCft(lengthMm: number, widthMm: number, thicknessMm: number, qty: number): number {
  if (qty === 0) return 0;
  const cft = ((lengthMm / 304.8) * (widthMm / 304.8) * (thicknessMm / 304.8)) * qty;
  return Math.round(cft * 10000) / 10000;
}

export interface BomTarget {
  lengthMm: number;
  widthMm: number;
  thicknessMm: number;
  bomPieceKey: string;
  toleranceMm?: number;
}

export function autoTagRow(
  lengthMm: number,
  widthMm: number,
  thicknessMm: number,
  bomTargets: BomTarget[],
  toleranceMm: number = 1
): { classification: string; tag: string; bomPieceKey: string | null } {
  for (const target of bomTargets) {
    const tol = target.toleranceMm ?? toleranceMm;
    const matchL = Math.abs(lengthMm - target.lengthMm) <= tol;
    const matchW = Math.abs(widthMm - target.widthMm) <= tol;
    const matchT = Math.abs(thicknessMm - target.thicknessMm) <= tol;

    if (matchL && matchW && matchT) {
      return {
        classification: 'BOM_SIZE',
        tag: 'BOM_SIZE',
        bomPieceKey: target.bomPieceKey,
      };
    }
  }

  return { classification: 'SCRAP', tag: 'SCRAP', bomPieceKey: null };
}

export interface EditableOutputRow {
  id: string;
  isNew: boolean;
  lengthMm: number;
  widthMm: number;
  thicknessMm: number;
  plannedQty: number;
  actualQty: number;
  classification: string;
  tag: string;
  bomPieceKey: string | null;
  reason: string;
  computedCft: number;
  originalClassification?: string;
}

export interface ReconciliationState {
  inputCft: number;
  actualOutputCft: number;
  kerfLossCft: number;
  sizeWasteCft: number;
  additionalScrapCft: number;
  scrapFromReclassifiedCft: number;
  delta: number;
  isReconciled: boolean;
}

export function computeReconciliation(
  step: { input_cft: number; kerf_loss_cft: number; size_waste_cft: number },
  rows: EditableOutputRow[],
  threshold: number
): ReconciliationState {
  const inputCft = step.input_cft;
  const kerfLossCft = step.kerf_loss_cft;
  const sizeWasteCft = step.size_waste_cft;

  let actualOutputCft = 0;
  let additionalScrapCft = 0;
  let scrapFromReclassifiedCft = 0;

  for (const row of rows) {
    if (row.isNew) {
      additionalScrapCft += row.computedCft;
    } else if (row.classification === 'SCRAP' && row.originalClassification !== 'SCRAP') {
      scrapFromReclassifiedCft += row.computedCft;
    } else if (row.classification !== 'SCRAP') {
      actualOutputCft += row.computedCft;
    }
    // Existing SCRAP rows that were always SCRAP are already in step.size_waste_cft
  }

  const totalAccounted = actualOutputCft + kerfLossCft + sizeWasteCft
    + additionalScrapCft + scrapFromReclassifiedCft;
  const delta = inputCft - totalAccounted;
  const isReconciled = Math.abs(delta) < threshold;

  return {
    inputCft, actualOutputCft, kerfLossCft, sizeWasteCft,
    additionalScrapCft, scrapFromReclassifiedCft, delta, isReconciled,
  };
}

export function buildCompletePayload(
  step: { input_cft: number },
  rows: EditableOutputRow[],
  reconciliation: ReconciliationState
): any {
  const outputAdjustments = rows
    .filter(r => !r.isNew)
    .filter(r => r.actualQty !== r.plannedQty || r.classification !== r.originalClassification)
    .map(r => ({
      output_piece_id: r.id,
      actual_qty: r.actualQty,
      ...(r.classification !== r.originalClassification && {
        reclassify_to: r.classification,
        tag: r.tag,
      }),
    }));

  const additionalScrap = rows
    .filter(r => r.isNew && r.actualQty > 0)
    .map(r => ({
      length_mm: r.lengthMm,
      width_mm: r.widthMm,
      thickness_mm: r.thicknessMm,
      qty: r.actualQty,
      reason: r.reason,
    }));

  return {
    actual_loss_cft: reconciliation.additionalScrapCft + reconciliation.scrapFromReclassifiedCft,
    actual_input_cft: step.input_cft,
    actual_output_cft: reconciliation.actualOutputCft,
    output_adjustments: outputAdjustments,
    additional_scrap: additionalScrap,
  };
}

// ── Detail View — grouped by input lot ─────────────────────────────────────

function OrderDetail({ orderId, onBack, onCopyEdit }: { orderId: string; onBack: () => void; onCopyEdit: (data: any) => void }) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState('');
  const [stepLoss, setStepLoss] = useState<Record<string, string>>({});
  const [expandedLot, setExpandedLot] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try { setData(await conversionApi.get(orderId)); }
    catch { alert('Failed to load order'); }
    finally { setLoading(false); }
  }, [orderId]);

  useEffect(() => { load(); }, [load]);

  if (loading || !data) return <div style={{ padding: 32, color: '#9ca3af' }}>Loading…</div>;

  const { order, input_lots, steps, output_pieces, dependencies } = data;

  // Group steps and outputs by input_lot_id
  const lotGroups = input_lots.map((lot: any) => {
    const lotSteps = steps.filter((s: any) => s.input_lot_id === lot.id);
    const lotOutputs = output_pieces.filter((o: any) => o.input_lot_id === lot.id);
    return { lot, steps: lotSteps, outputs: lotOutputs };
  });

  const handleCompleteStep = async (stepId: string) => {
    setActionLoading(stepId);
    try {
      await conversionApi.completeStep(orderId, stepId, { actual_loss_cft: parseFloat(stepLoss[stepId] || '0') });
      load();
    } catch (e: any) { alert(e?.response?.data?.detail || 'Failed'); }
    finally { setActionLoading(''); }
  };

  const handleCompleteAll = async () => {
    if (!window.confirm('Complete all remaining steps?')) return;
    setActionLoading('complete-all');
    try { await conversionApi.complete(orderId); load(); }
    catch (e: any) { alert(e?.response?.data?.detail || 'Failed'); }
    finally { setActionLoading(''); }
  };

  const handleCancel = async () => {
    if (!window.confirm('Cancel this conversion order? Input inventory will be unblocked.')) return;
    setActionLoading('cancel');
    try { await conversionApi.cancel(orderId); load(); }
    catch (e: any) { alert(e?.response?.data?.detail || 'Failed'); }
    finally { setActionLoading(''); }
  };

  return (
    <div>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 20 }}>
        <div>
          <button onClick={onBack} style={{ fontSize: 12, color: '#6b7280', background: 'none', border: 'none', cursor: 'pointer', marginBottom: 8 }}>← Back to list</button>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span style={{ fontSize: 20, fontWeight: 700 }}>{order.order_number}</span>
            <Badge status={order.status} />
            <span style={{ fontSize: 12, color: '#6b7280' }}>Source: {order.source}</span>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {/* Copy & Edit */}
          <button onClick={() => onCopyEdit(data)} style={{ padding: '7px 16px', fontSize: 13, background: '#eff6ff', color: '#1d4ed8', border: '1px solid #bfdbfe', borderRadius: 6, cursor: 'pointer', fontWeight: 600 }}>
            📋 Copy &amp; Edit
          </button>
          {(order.status === 'OPEN' || order.status === 'IN_PROGRESS') && (
            <>
              <button onClick={handleCompleteAll} disabled={!!actionLoading} style={{ padding: '7px 16px', fontSize: 13, background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontWeight: 600 }}>
                {actionLoading === 'complete-all' ? 'Completing…' : '⚡ Complete All'}
              </button>
              <button onClick={handleCancel} disabled={!!actionLoading} style={{ padding: '7px 16px', fontSize: 13, background: '#fee2e2', color: '#dc2626', border: '1px solid #fca5a5', borderRadius: 6, cursor: 'pointer' }}>Cancel</button>
            </>
          )}
        </div>
      </div>

      {/* Metrics */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 10, marginBottom: 20 }}>
        {[
          { label: 'Input CFT', value: order.total_input_cft?.toFixed(2) },
          { label: 'Output CFT', value: order.total_output_cft?.toFixed(2) },
          { label: 'Kerf Waste', value: `${order.total_kerf_waste_cft?.toFixed(2)} CFT` },
          { label: 'Size Waste', value: `${order.total_size_waste_cft?.toFixed(2)} CFT` },
          { label: 'Waste %', value: `${order.total_waste_pct?.toFixed(1)}%`, alert: order.total_waste_pct > 25 },
          { label: 'Kerf Blade', value: `${order.kerf_mm ?? 3}mm` },
        ].map((m) => (
          <div key={m.label} style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 8, padding: '12px 14px', textAlign: 'center' }}>
            <div style={{ fontSize: 18, fontWeight: 800, color: (m as any).alert ? '#dc2626' : '#1d4ed8' }}>{m.value}</div>
            <div style={{ fontSize: 11, color: '#6b7280', marginTop: 3 }}>{m.label}</div>
          </div>
        ))}
      </div>

      {/* Grouped by Input Lot — shows input → steps → outputs per lot */}
      {lotGroups.map(({ lot, steps: lotSteps, outputs: lotOutputs }: any) => {
        const isExpanded = expandedLot === lot.id;
        const bomCount = lotOutputs.filter((o: any) => o.classification === 'BOM_SIZE').length;
        const matCount = lotOutputs.filter((o: any) => o.classification === 'MATERIAL').length;
        const scrapCount = lotOutputs.filter((o: any) => o.classification === 'SCRAP').length;
        return (
          <div key={lot.id} style={{ ...cardStyle, padding: 0, overflow: 'hidden' }}>
            {/* Lot header */}
            <div onClick={() => setExpandedLot(isExpanded ? null : lot.id)}
              style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', background: '#f9fafb', cursor: 'pointer', borderBottom: isExpanded ? '1px solid #e5e7eb' : 'none' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <span style={{ fontSize: 14, fontWeight: 700 }}>📦 {lot.material_name}</span>
                <span style={{ fontSize: 12, fontFamily: 'monospace', color: '#6b7280' }}>{lot.length_mm}×{lot.width_mm}×{lot.thickness_mm}mm</span>
                <span style={{ fontSize: 12, color: '#374151' }}>{lot.qty_pcs || '—'} pcs · {lot.qty_cft?.toFixed(2)} CFT</span>
                {lot.blocked && <span style={{ fontSize: 10, color: '#dc2626', fontWeight: 600 }}>🔒 Blocked</span>}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {bomCount > 0 && <span style={{ fontSize: 10, padding: '2px 6px', borderRadius: 8, background: '#dcfce7', color: '#15803d' }}>🟢 {bomCount} BOM</span>}
                {matCount > 0 && <span style={{ fontSize: 10, padding: '2px 6px', borderRadius: 8, background: '#fef9c3', color: '#92400e' }}>🟡 {matCount} Material</span>}
                {scrapCount > 0 && <span style={{ fontSize: 10, padding: '2px 6px', borderRadius: 8, background: '#fee2e2', color: '#dc2626' }}>🔴 {scrapCount} Scrap</span>}
                <span style={{ fontSize: 11, color: '#9ca3af', marginLeft: 4 }}>{lotSteps.length} step{lotSteps.length !== 1 ? 's' : ''}</span>
                <span style={{ fontSize: 14, color: '#9ca3af' }}>{isExpanded ? '▾' : '▸'}</span>
              </div>
            </div>

            {isExpanded && (
              <div style={{ padding: 16 }}>
                {/* Spreadsheet-like processing plan table */}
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
                      <th style={th}>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lotSteps.map((step: any) => {
                      const stepOutputs = lotOutputs.filter((o: any) => o.step_id === step.id);
                      const isCompleted = step.status === 'COMPLETED';
                      const rowCount = Math.max(stepOutputs.length, 1);
                      return stepOutputs.length > 0 ? stepOutputs.map((o: any, oi: number) => {
                        const cls = CLASSIFICATION_STYLE[o.classification] || CLASSIFICATION_STYLE.SCRAP;
                        return (
                          <tr key={`${step.id}-${oi}`} style={{ background: isCompleted ? '#f0fdf4' : (oi % 2 === 0 ? '#fff' : '#fafafa'), borderTop: oi === 0 ? '1px solid #e5e7eb' : 'none' }}>
                            {oi === 0 && (
                              <>
                                <td rowSpan={rowCount} style={{ ...td, fontWeight: 700, color: '#6b7280', verticalAlign: 'top' }}>{step.sequence}</td>
                                <td rowSpan={rowCount} style={{ ...td, fontFamily: 'monospace', fontSize: 11, verticalAlign: 'top' }}>
                                  {step.input_length_mm}×{step.input_width_mm}×{step.input_thickness_mm}mm
                                </td>
                                <td rowSpan={rowCount} style={{ ...td, textAlign: 'right', verticalAlign: 'top' }}>{step.input_qty}</td>
                                <td rowSpan={rowCount} style={{ ...td, textAlign: 'right', fontWeight: 600, verticalAlign: 'top' }}>{step.input_cft?.toFixed(2) || '—'}</td>
                                <td rowSpan={rowCount} style={{ ...td, verticalAlign: 'top' }}>
                                  <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 10, background: `${OP_COLOR[step.operation] || '#6b7280'}20`, color: OP_COLOR[step.operation] || '#6b7280', fontWeight: 700 }}>{step.operation}</span>
                                </td>
                                <td rowSpan={rowCount} style={{ ...td, textAlign: 'right', verticalAlign: 'top' }}>{step.num_cuts || '—'}</td>
                              </>
                            )}
                            <td style={{ ...td, fontFamily: 'monospace', fontSize: 11 }}>
                              {o.length_mm}×{o.width_mm}×{o.thickness_mm}mm
                            </td>
                            <td style={{ ...td, textAlign: 'right' }}>{o.actual_qty ?? o.qty}</td>
                            <td style={{ ...td, textAlign: 'right', color: o.classification === 'SCRAP' ? '#9ca3af' : undefined }}>
                              {o.classification === 'SCRAP' ? '—' : (o.volume_cft?.toFixed(2) || '—')}
                            </td>
                            <td style={td}>
                              <span style={{ fontSize: 10, padding: '2px 7px', borderRadius: 10, background: cls.bg, color: cls.color, fontWeight: 600 }}>
                                {cls.icon} {o.tag || o.classification}
                              </span>
                            </td>
                            {oi === 0 && (
                              <>
                                <td rowSpan={rowCount} style={{ ...td, textAlign: 'right', color: '#d97706', verticalAlign: 'top' }}>{step.kerf_loss_cft ? step.kerf_loss_cft.toFixed(4) : '—'}</td>
                                <td rowSpan={rowCount} style={{ ...td, textAlign: 'right', color: '#dc2626', verticalAlign: 'top' }}>
                                  {(() => {
                                    const stepScrap = stepOutputs.filter((p: any) => p.classification === 'SCRAP').reduce((s: number, p: any) => s + (p.volume_cft || 0), 0);
                                    const totalWaste = (step.size_waste_cft || 0) + stepScrap;
                                    return totalWaste > 0 ? totalWaste.toFixed(4) : '—';
                                  })()}
                                </td>
                                <td rowSpan={rowCount} style={{ ...td, verticalAlign: 'top' }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                                    <Badge status={step.status} />
                                    {!isCompleted && (order.status === 'OPEN' || order.status === 'IN_PROGRESS') && (
                                      <button onClick={() => handleCompleteStep(step.id)} disabled={!!actionLoading}
                                        style={{ padding: '2px 8px', fontSize: 10, background: '#16a34a', color: '#fff', border: 'none', borderRadius: 4, cursor: 'pointer' }}>
                                        {actionLoading === step.id ? '…' : '✓'}
                                      </button>
                                    )}
                                  </div>
                                  {isCompleted && step.actual_loss_cft > 0 && (
                                    <div style={{ fontSize: 10, color: '#dc2626', marginTop: 2 }}>Loss: {step.actual_loss_cft} CFT</div>
                                  )}
                                </td>
                              </>
                            )}
                          </tr>
                        );
                      }) : (
                        <tr key={step.id} style={{ background: isCompleted ? '#f0fdf4' : '#fff', borderTop: '1px solid #e5e7eb' }}>
                          <td style={{ ...td, fontWeight: 700, color: '#6b7280' }}>{step.sequence}</td>
                          <td style={{ ...td, fontFamily: 'monospace', fontSize: 11 }}>{step.input_length_mm}×{step.input_width_mm}×{step.input_thickness_mm}mm</td>
                          <td style={{ ...td, textAlign: 'right' }}>{step.input_qty}</td>
                          <td style={{ ...td, textAlign: 'right', fontWeight: 600 }}>{step.input_cft?.toFixed(2) || '—'}</td>
                          <td style={td}>
                            <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 10, background: `${OP_COLOR[step.operation] || '#6b7280'}20`, color: OP_COLOR[step.operation] || '#6b7280', fontWeight: 700 }}>{step.operation}</span>
                          </td>
                          <td style={{ ...td, textAlign: 'right' }}>{step.num_cuts || '—'}</td>
                          <td colSpan={3} style={{ ...td, color: '#9ca3af' }}>No output pieces</td>
                          <td style={td}>—</td>
                          <td style={{ ...td, textAlign: 'right', color: '#d97706' }}>{step.kerf_loss_cft ? step.kerf_loss_cft.toFixed(4) : '—'}</td>
                          <td style={{ ...td, textAlign: 'right', color: '#dc2626' }}>{step.size_waste_cft ? step.size_waste_cft.toFixed(4) : '—'}</td>
                          <td style={td}><Badge status={step.status} /></td>
                        </tr>
                      );
                    })}
                  </tbody>
                  {/* Reconciliation footer */}
                  <tfoot>
                    <tr style={{ background: '#f0f9ff', borderTop: '2px solid #1d4ed8' }}>
                      <td colSpan={3} style={{ ...td, fontWeight: 700, fontSize: 11 }}>TOTAL</td>
                      <td style={{ ...td, textAlign: 'right', fontWeight: 700 }}>{lot.qty_cft?.toFixed(2)}</td>
                      <td colSpan={2} style={td}></td>
                      {(() => {
                        // Net output: subtract qty consumed by subsequent steps from each output piece
                        const consumedTracker: Record<string, number> = {};
                        lotSteps.slice(1).forEach((st: any) => {
                          const ik = `${Math.round(st.input_length_mm)}x${Math.round(st.input_width_mm)}x${Math.round(st.input_thickness_mm)}`;
                          consumedTracker[ik] = (consumedTracker[ik] || 0) + (st.input_qty || 0);
                        });
                        let netOutputCft = 0;
                        const scrapCft = lotOutputs.filter((o: any) => o.classification === 'SCRAP').reduce((s: number, o: any) => s + (o.volume_cft || 0), 0);
                        lotOutputs.filter((o: any) => o.classification !== 'SCRAP').forEach((o: any) => {
                          const ok = `${Math.round(o.length_mm)}x${Math.round(o.width_mm)}x${Math.round(o.thickness_mm)}`;
                          const consumed = consumedTracker[ok] || 0;
                          const netQty = Math.max(0, (o.qty || 0) - consumed);
                          if (consumed > 0) consumedTracker[ok] = Math.max(0, consumed - (o.qty || 0));
                          if (netQty > 0) {
                            const perPiece = o.qty > 0 ? (o.volume_cft || 0) / o.qty : 0;
                            netOutputCft += netQty * perPiece;
                          }
                        });
                        const totalKerf = lotSteps.reduce((s: number, st: any) => s + (st.kerf_loss_cft || 0), 0);
                        const totalSizeWaste = lotSteps.reduce((s: number, st: any) => s + (st.size_waste_cft || 0), 0) + scrapCft;
                        const totalLoss = totalKerf + totalSizeWaste;
                        const diff = Math.abs(lot.qty_cft - netOutputCft - totalLoss);
                        const reconciled = diff < 0.05;
                        return (
                          <>
                            <td colSpan={2} style={{ ...td, fontSize: 11, fontWeight: 600 }}>
                              Net Output (BOM + unused Raw)
                            </td>
                            <td style={{ ...td, textAlign: 'right', fontWeight: 700 }}>{netOutputCft.toFixed(2)}</td>
                            <td style={td}></td>
                            <td style={{ ...td, textAlign: 'right', fontWeight: 700, color: '#d97706' }}>{totalKerf.toFixed(4)}</td>
                            <td style={{ ...td, textAlign: 'right', fontWeight: 700, color: '#dc2626' }}>
                              {totalSizeWaste.toFixed(4)}{scrapCft > 0 ? ` (scrap: ${scrapCft.toFixed(4)})` : ''}
                            </td>
                            <td style={td}></td>
                          </>
                        );
                      })()}
                    </tr>
                    {/* Reconciliation check */}
                    {(() => {
                      const consumedTracker: Record<string, number> = {};
                      lotSteps.slice(1).forEach((st: any) => {
                        const ik = `${Math.round(st.input_length_mm)}x${Math.round(st.input_width_mm)}x${Math.round(st.input_thickness_mm)}`;
                        consumedTracker[ik] = (consumedTracker[ik] || 0) + (st.input_qty || 0);
                      });
                      let netOutputCft = 0;
                      const scrapCft = lotOutputs.filter((o: any) => o.classification === 'SCRAP').reduce((s: number, o: any) => s + (o.volume_cft || 0), 0);
                      lotOutputs.filter((o: any) => o.classification !== 'SCRAP').forEach((o: any) => {
                        const ok = `${Math.round(o.length_mm)}x${Math.round(o.width_mm)}x${Math.round(o.thickness_mm)}`;
                        const consumed = consumedTracker[ok] || 0;
                        const netQty = Math.max(0, (o.qty || 0) - consumed);
                        if (consumed > 0) consumedTracker[ok] = Math.max(0, consumed - (o.qty || 0));
                        if (netQty > 0) {
                          const perPiece = o.qty > 0 ? (o.volume_cft || 0) / o.qty : 0;
                          netOutputCft += netQty * perPiece;
                        }
                      });
                      const totalKerf = lotSteps.reduce((s: number, st: any) => s + (st.kerf_loss_cft || 0), 0);
                      const totalSizeWaste = lotSteps.reduce((s: number, st: any) => s + (st.size_waste_cft || 0), 0) + scrapCft;
                      const totalLoss = totalKerf + totalSizeWaste;
                      const diff = Math.abs(lot.qty_cft - netOutputCft - totalLoss);
                      const reconciled = diff < 0.05;
                      return (
                        <tr style={{ background: reconciled ? '#f0fdf4' : '#fef2f2' }}>
                          <td colSpan={13} style={{ ...td, fontSize: 11, fontWeight: 600, color: reconciled ? '#16a34a' : '#dc2626' }}>
                            {reconciled ? '✓' : '⚠'} Input ({lot.qty_cft?.toFixed(4)}) = Net Output ({netOutputCft.toFixed(4)}) + Loss ({totalLoss.toFixed(4)})
                            {!reconciled && ` — Δ ${diff.toFixed(4)} CFT`}
                          </td>
                        </tr>
                      );
                    })()}
                  </tfoot>
                </table>

                {/* Step completion controls for active orders */}
                {(order.status === 'OPEN' || order.status === 'IN_PROGRESS') && lotSteps.some((s: any) => s.status !== 'COMPLETED') && (
                  <div style={{ marginTop: 12, padding: 10, background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 6 }}>
                    <div style={{ fontSize: 11, fontWeight: 600, color: '#92400e', marginBottom: 6 }}>Complete Steps with Actuals</div>
                    {lotSteps.filter((s: any) => s.status !== 'COMPLETED').map((step: any) => (
                      <div key={step.id} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                        <span style={{ fontSize: 11, fontWeight: 600, color: '#6b7280', width: 100 }}>#{step.sequence} {step.operation}</span>
                        <input type="number" min="0" step="0.01" placeholder="Actual loss CFT"
                          value={stepLoss[step.id] || ''}
                          onChange={(e) => setStepLoss((p) => ({ ...p, [step.id]: e.target.value }))}
                          style={{ width: 100, padding: '3px 6px', fontSize: 11, border: '1px solid #d1d5db', borderRadius: 4 }} />
                        <button onClick={() => handleCompleteStep(step.id)} disabled={!!actionLoading}
                          style={{ padding: '3px 12px', fontSize: 11, background: '#16a34a', color: '#fff', border: 'none', borderRadius: 4, cursor: 'pointer' }}>
                          {actionLoading === step.id ? 'Completing…' : '✓ Complete'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {/* Ungrouped outputs (no step) */}
                {lotOutputs.filter((o: any) => !o.step_id).length > 0 && (
                  <div style={{ marginTop: 8 }}>
                    <div style={{ fontSize: 10, color: '#9ca3af', fontWeight: 600, marginBottom: 4 }}>DIRECT OUTPUTS (no step)</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {lotOutputs.filter((o: any) => !o.step_id).map((o: any) => {
                        const cls = CLASSIFICATION_STYLE[o.classification] || CLASSIFICATION_STYLE.SCRAP;
                        return (
                          <div key={o.id} style={{ padding: '4px 10px', borderRadius: 6, background: cls.bg, color: cls.color, fontSize: 12, border: `1px solid ${cls.color}33` }}>
                            {cls.icon} {o.qty}× {o.length_mm}×{o.width_mm}×{o.thickness_mm}mm <ClassBadge classification={o.classification} />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}

      {/* Dependencies */}
      {dependencies.length > 0 && (
        <div style={cardStyle}>
          <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 10 }}>Linked Customer Orders ({dependencies.length})</div>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr>
              <th style={th}>Sales Order ID</th><th style={th}>BOM Piece</th>
              <th style={{ ...th, textAlign: 'right' }}>Qty Needed</th><th style={th}>Fulfilled</th>
            </tr></thead>
            <tbody>
              {dependencies.map((d: any) => (
                <tr key={d.id}>
                  <td style={{ ...td, fontFamily: 'monospace', fontSize: 12 }}>{d.sales_order_id}</td>
                  <td style={{ ...td, fontSize: 12 }}>{d.bom_piece_key || '—'}</td>
                  <td style={{ ...td, textAlign: 'right' }}>{d.qty_needed}</td>
                  <td style={td}>{d.fulfilled ? <span style={{ color: '#16a34a', fontWeight: 600 }}>✓ Yes</span> : <span style={{ color: '#d97706' }}>Pending</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ── Manual Plan Modal (with Copy & Edit + side-by-side comparison) ──────────

const OPERATIONS = ['HT', 'CUT_LENGTH', 'CUT_WIDTH', 'CUT_THICKNESS', 'PLANE'];
const CLASSIFICATIONS = ['BOM_SIZE', 'MATERIAL', 'RAW', 'SCRAP'];

interface ManualLot { material_name: string; length_mm: string; width_mm: string; thickness_mm: string; qty_pcs: string; qty_cft: string; inventory_id: string }
interface ManualStep { input_lot_index: number; operation: string; input_length_mm: string; input_width_mm: string; input_thickness_mm: string; input_qty: string; num_cuts: string; kerf_loss_cft: string; size_waste_cft: string; input_cft: string; output_cft: string }
interface ManualOutput { step_index: number; input_lot_index: number; length_mm: string; width_mm: string; thickness_mm: string; qty: string; classification: string; tag: string; bom_piece_key: string; volume_cft: string }

function ComparisonCard({ original }: { original: any }) {
  if (!original) return null;
  const o = original.order;
  return (
    <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: 8, padding: 14, marginBottom: 16 }}>
      <div style={{ fontSize: 12, fontWeight: 700, color: '#1d4ed8', marginBottom: 8 }}>📊 Original Plan: {o.order_number} ({o.source})</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
        {[
          { label: 'Input', value: `${o.total_input_cft?.toFixed(2)} CFT` },
          { label: 'Output', value: `${o.total_output_cft?.toFixed(2)} CFT` },
          { label: 'Waste', value: `${o.total_waste_pct?.toFixed(1)}%` },
          { label: 'Ops', value: o.total_operations },
        ].map((m) => (
          <div key={m.label} style={{ background: '#fff', borderRadius: 6, padding: '6px 8px', textAlign: 'center' }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: '#374151' }}>{m.value}</div>
            <div style={{ fontSize: 10, color: '#6b7280' }}>{m.label}</div>
          </div>
        ))}
      </div>
      <div style={{ marginTop: 8, fontSize: 11, color: '#6b7280' }}>
        {original.input_lots?.length || 0} input lots · {original.steps?.length || 0} steps · {original.output_pieces?.length || 0} output pieces
      </div>
    </div>
  );
}

export function ManualPlanModal({ onClose, onCreated, prefill }: { onClose: () => void; onCreated: () => void; prefill?: any }) {
  const [inventory, setInventory] = useState<any[]>([]);
  const [notes, setNotes] = useState(prefill ? `Copied from ${prefill.order?.order_number || 'auto plan'} — manually edited` : '');
  const [kerfMm, setKerfMm] = useState(prefill?.order?.kerf_mm?.toString() || '3');
  const [lots, setLots] = useState<ManualLot[]>(() => {
    if (prefill?.input_lots?.length) {
      return prefill.input_lots.map((l: any) => ({
        material_name: l.material_name || '', length_mm: String(l.length_mm || ''), width_mm: String(l.width_mm || ''),
        thickness_mm: String(l.thickness_mm || ''), qty_pcs: String(l.qty_pcs || '1'), qty_cft: String(l.qty_cft || ''), inventory_id: l.inventory_id || '',
      }));
    }
    return [{ material_name: '', length_mm: '', width_mm: '', thickness_mm: '', qty_pcs: '1', qty_cft: '', inventory_id: '' }];
  });
  const [steps, setSteps] = useState<ManualStep[]>(() => {
    if (prefill?.steps?.length) {
      return prefill.steps.map((s: any) => ({
        input_lot_index: s.input_lot_index ?? 0, operation: s.operation || 'CUT_LENGTH',
        input_length_mm: String(s.input_length_mm || ''), input_width_mm: String(s.input_width_mm || ''),
        input_thickness_mm: String(s.input_thickness_mm || ''), input_qty: String(s.input_qty || '1'),
        num_cuts: String(s.num_cuts || '0'), kerf_loss_cft: String(s.kerf_loss_cft || '0'),
        size_waste_cft: String(s.size_waste_cft || '0'), input_cft: String(s.input_cft || '0'), output_cft: String(s.output_cft || '0'),
      }));
    }
    return [{ input_lot_index: 0, operation: 'CUT_LENGTH', input_length_mm: '', input_width_mm: '', input_thickness_mm: '', input_qty: '1', num_cuts: '0', kerf_loss_cft: '0', size_waste_cft: '0', input_cft: '0', output_cft: '0' }];
  });
  const [outputs, setOutputs] = useState<ManualOutput[]>(() => {
    if (prefill?.output_pieces?.length) {
      return prefill.output_pieces.map((o: any) => ({
        step_index: o.step_index ?? 0, input_lot_index: o.input_lot_index ?? 0,
        length_mm: String(o.length_mm || ''), width_mm: String(o.width_mm || ''), thickness_mm: String(o.thickness_mm || ''),
        qty: String(o.qty || '1'), classification: o.classification || 'BOM_SIZE', tag: o.tag || '', bom_piece_key: o.bom_piece_key || '', volume_cft: String(o.volume_cft || '0'),
      }));
    }
    return [{ step_index: 0, input_lot_index: 0, length_mm: '', width_mm: '', thickness_mm: '', qty: '1', classification: 'BOM_SIZE', tag: '', bom_piece_key: '', volume_cft: '0' }];
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { inventoryApi.getInventory().then(setInventory).catch(() => {}); }, []);

  const updateLot = (i: number, field: keyof ManualLot, val: string) => setLots((p) => p.map((l, idx) => idx === i ? { ...l, [field]: val } : l));
  const updateStep = (i: number, field: keyof ManualStep, val: string | number) => setSteps((p) => p.map((s, idx) => idx === i ? { ...s, [field]: val } : s));
  const updateOutput = (i: number, field: keyof ManualOutput, val: string | number) => setOutputs((p) => p.map((o, idx) => idx === i ? { ...o, [field]: val } : o));

  const selectInventory = (i: number, invId: string) => {
    const inv = inventory.find((r: any) => r.id === invId);
    if (inv) setLots((p) => p.map((l, idx) => idx === i ? { ...l, inventory_id: invId, material_name: inv.material_name, qty_cft: String(inv.quantity_free || 0), qty_pcs: '1' } : l));
  };

  const submit = async () => {
    if (lots.some((l) => !l.material_name || !l.qty_cft)) { setError('Fill in all input lot fields.'); return; }
    if (steps.length === 0) { setError('Add at least one step.'); return; }
    setSaving(true); setError('');
    try {
      await conversionApi.create({
        source: 'MANUAL', notes: notes || undefined, kerf_mm: parseFloat(kerfMm) || 3,
        input_lots: lots.map((l) => ({ inventory_id: l.inventory_id || null, material_name: l.material_name, length_mm: parseFloat(l.length_mm) || 0, width_mm: parseFloat(l.width_mm) || 0, thickness_mm: parseFloat(l.thickness_mm) || 0, qty_pcs: parseInt(l.qty_pcs) || 1, qty_cft: parseFloat(l.qty_cft) || 0 })),
        steps: steps.map((s, i) => ({ input_lot_index: Number(s.input_lot_index), sequence: i + 1, operation: s.operation, input_length_mm: parseFloat(s.input_length_mm) || 0, input_width_mm: parseFloat(s.input_width_mm) || 0, input_thickness_mm: parseFloat(s.input_thickness_mm) || 0, input_qty: parseInt(s.input_qty) || 1, num_cuts: parseInt(s.num_cuts) || 0, kerf_loss_cft: parseFloat(s.kerf_loss_cft) || 0, size_waste_cft: parseFloat(s.size_waste_cft) || 0, input_cft: parseFloat(s.input_cft) || 0, output_cft: parseFloat(s.output_cft) || 0, kerf_mm: parseFloat(kerfMm) || 3 })),
        output_pieces: outputs.map((o) => ({ step_index: Number(o.step_index), input_lot_index: Number(o.input_lot_index), length_mm: parseFloat(o.length_mm) || 0, width_mm: parseFloat(o.width_mm) || 0, thickness_mm: parseFloat(o.thickness_mm) || 0, qty: parseInt(o.qty) || 1, classification: o.classification, tag: o.tag || null, bom_piece_key: o.bom_piece_key || null, volume_cft: parseFloat(o.volume_cft) || 0 })),
        dependent_order_ids: [],
      });
      onCreated(); onClose();
    } catch (e: any) { setError(e?.response?.data?.detail || 'Failed to create'); }
    finally { setSaving(false); }
  };

  const overlay: React.CSSProperties = { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 };
  const modal: React.CSSProperties = { background: '#fff', borderRadius: 10, padding: 24, width: 780, maxHeight: '90vh', overflowY: 'auto', boxShadow: '0 8px 32px rgba(0,0,0,0.18)' };
  const label: React.CSSProperties = { fontSize: 12, color: '#374151', fontWeight: 600, marginBottom: 4, marginTop: 12, display: 'block' };
  const inp: React.CSSProperties = { padding: '6px 8px', fontSize: 12, border: '1px solid #d1d5db', borderRadius: 4, width: '100%', boxSizing: 'border-box' as const };

  return (
    <div style={overlay}>
      <div style={modal}>
        <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 4 }}>{prefill ? '📋 Copy & Edit Conversion Plan' : 'Create Manual Conversion Plan'}</div>
        <div style={{ fontSize: 12, color: '#6b7280', marginBottom: 16 }}>
          {prefill ? 'Editing a copy of the original plan. Modify as needed, then save as a new MANUAL order.' : 'Define input lots, processing steps, and expected output pieces.'}
        </div>

        {/* Side-by-side comparison with original */}
        {prefill && <ComparisonCard original={prefill} />}

        <label style={label}>Notes</label>
        <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional notes" style={inp} />

        <div style={{ display: 'flex', gap: 12, marginTop: 12 }}>
          <div style={{ flex: 1 }}>
            <label style={label}>Kerf Blade Width (mm)</label>
            <input value={kerfMm} onChange={(e) => setKerfMm(e.target.value)} placeholder="3" style={{ ...inp, width: 80 }} />
          </div>
        </div>

        {/* Input Lots */}
        <div style={{ ...label, marginTop: 16 }}>Input Lots</div>
        {lots.map((l, i) => (
          <div key={i} style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 6 }}>
            <select value={l.inventory_id} onChange={(e) => selectInventory(i, e.target.value)} style={{ ...inp, flex: 2 }}>
              <option value="">— select from inventory —</option>
              {inventory.map((inv: any) => <option key={inv.id} value={inv.id}>{inv.material_name} ({inv.quantity_free?.toFixed(1)} free)</option>)}
            </select>
            <input value={l.length_mm} onChange={(e) => updateLot(i, 'length_mm', e.target.value)} placeholder="L mm" style={{ ...inp, flex: 1 }} />
            <input value={l.width_mm} onChange={(e) => updateLot(i, 'width_mm', e.target.value)} placeholder="W mm" style={{ ...inp, flex: 1 }} />
            <input value={l.thickness_mm} onChange={(e) => updateLot(i, 'thickness_mm', e.target.value)} placeholder="T mm" style={{ ...inp, flex: 1 }} />
            <input value={l.qty_pcs} onChange={(e) => updateLot(i, 'qty_pcs', e.target.value)} placeholder="Pcs" style={{ ...inp, flex: 0.6 }} />
            <input value={l.qty_cft} onChange={(e) => updateLot(i, 'qty_cft', e.target.value)} placeholder="CFT" style={{ ...inp, flex: 1 }} />
            {lots.length > 1 && <button onClick={() => setLots((p) => p.filter((_, idx) => idx !== i))} style={{ background: 'none', border: 'none', color: '#dc2626', cursor: 'pointer', fontSize: 14 }}>✕</button>}
          </div>
        ))}
        <button onClick={() => setLots((p) => [...p, { material_name: '', length_mm: '', width_mm: '', thickness_mm: '', qty_pcs: '1', qty_cft: '', inventory_id: '' }])} style={{ fontSize: 11, color: '#2563eb', background: 'none', border: 'none', cursor: 'pointer' }}>+ Add lot</button>

        {/* Steps */}
        <div style={{ ...label, marginTop: 16 }}>Processing Steps</div>
        {steps.map((s, i) => (
          <div key={i} style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 6, flexWrap: 'wrap' }}>
            <select value={s.input_lot_index} onChange={(e) => updateStep(i, 'input_lot_index', e.target.value)} style={{ ...inp, flex: 1 }}>
              {lots.map((_, li) => <option key={li} value={li}>Lot {li + 1}</option>)}
            </select>
            <select value={s.operation} onChange={(e) => updateStep(i, 'operation', e.target.value)} style={{ ...inp, flex: 1 }}>
              {OPERATIONS.map((op) => <option key={op} value={op}>{op}</option>)}
            </select>
            <input value={s.input_length_mm} onChange={(e) => updateStep(i, 'input_length_mm', e.target.value)} placeholder="L" style={{ ...inp, flex: 0.7 }} />
            <input value={s.input_width_mm} onChange={(e) => updateStep(i, 'input_width_mm', e.target.value)} placeholder="W" style={{ ...inp, flex: 0.7 }} />
            <input value={s.input_thickness_mm} onChange={(e) => updateStep(i, 'input_thickness_mm', e.target.value)} placeholder="T" style={{ ...inp, flex: 0.7 }} />
            <input value={s.input_qty} onChange={(e) => updateStep(i, 'input_qty', e.target.value)} placeholder="Qty" style={{ ...inp, flex: 0.5 }} />
            <input value={s.num_cuts} onChange={(e) => updateStep(i, 'num_cuts', e.target.value)} placeholder="# Cuts" style={{ ...inp, flex: 0.5 }} />
            <input value={s.input_cft} onChange={(e) => updateStep(i, 'input_cft', e.target.value)} placeholder="In CFT" style={{ ...inp, flex: 0.6 }} />
            <input value={s.kerf_loss_cft} onChange={(e) => updateStep(i, 'kerf_loss_cft', e.target.value)} placeholder="Kerf" style={{ ...inp, flex: 0.5 }} />
            <input value={s.size_waste_cft} onChange={(e) => updateStep(i, 'size_waste_cft', e.target.value)} placeholder="Size W" style={{ ...inp, flex: 0.5 }} />
            {steps.length > 1 && <button onClick={() => setSteps((p) => p.filter((_, idx) => idx !== i))} style={{ background: 'none', border: 'none', color: '#dc2626', cursor: 'pointer', fontSize: 14 }}>✕</button>}
          </div>
        ))}
        <button onClick={() => setSteps((p) => [...p, { input_lot_index: 0, operation: 'CUT_LENGTH', input_length_mm: '', input_width_mm: '', input_thickness_mm: '', input_qty: '1', num_cuts: '0', kerf_loss_cft: '0', size_waste_cft: '0', input_cft: '0', output_cft: '0' }])} style={{ fontSize: 11, color: '#2563eb', background: 'none', border: 'none', cursor: 'pointer' }}>+ Add step</button>

        {/* Output Pieces */}
        <div style={{ ...label, marginTop: 16 }}>Output Pieces</div>
        {outputs.map((o, i) => (
          <div key={i} style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 6 }}>
            <select value={o.step_index} onChange={(e) => updateOutput(i, 'step_index', e.target.value)} style={{ ...inp, flex: 0.8 }}>
              {steps.map((_, si) => <option key={si} value={si}>Step {si + 1}</option>)}
            </select>
            <input value={o.length_mm} onChange={(e) => updateOutput(i, 'length_mm', e.target.value)} placeholder="L" style={{ ...inp, flex: 0.8 }} />
            <input value={o.width_mm} onChange={(e) => updateOutput(i, 'width_mm', e.target.value)} placeholder="W" style={{ ...inp, flex: 0.8 }} />
            <input value={o.thickness_mm} onChange={(e) => updateOutput(i, 'thickness_mm', e.target.value)} placeholder="T" style={{ ...inp, flex: 0.8 }} />
            <input value={o.qty} onChange={(e) => updateOutput(i, 'qty', e.target.value)} placeholder="Qty" style={{ ...inp, flex: 0.5 }} />
            <select value={o.classification} onChange={(e) => updateOutput(i, 'classification', e.target.value)} style={{ ...inp, flex: 1 }}>
              {CLASSIFICATIONS.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <input value={o.tag} onChange={(e) => updateOutput(i, 'tag', e.target.value)} placeholder="Tag" style={{ ...inp, flex: 0.6 }} />
            <input value={o.volume_cft} onChange={(e) => updateOutput(i, 'volume_cft', e.target.value)} placeholder="CFT" style={{ ...inp, flex: 0.6 }} />
            {outputs.length > 1 && <button onClick={() => setOutputs((p) => p.filter((_, idx) => idx !== i))} style={{ background: 'none', border: 'none', color: '#dc2626', cursor: 'pointer', fontSize: 14 }}>✕</button>}
          </div>
        ))}
        <button onClick={() => setOutputs((p) => [...p, { step_index: 0, input_lot_index: 0, length_mm: '', width_mm: '', thickness_mm: '', qty: '1', classification: 'BOM_SIZE', tag: '', bom_piece_key: '', volume_cft: '0' }])} style={{ fontSize: 11, color: '#2563eb', background: 'none', border: 'none', cursor: 'pointer' }}>+ Add output</button>

        {error && <div style={{ color: '#dc2626', fontSize: 12, marginTop: 12 }}>{error}</div>}
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 20 }}>
          <button onClick={onClose} style={{ padding: '8px 18px', fontSize: 13, background: '#f3f4f6', color: '#374151', border: '1px solid #d1d5db', borderRadius: 6, cursor: 'pointer' }}>Cancel</button>
          <button onClick={submit} disabled={saving} style={{ padding: '8px 18px', fontSize: 13, background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer' }}>{saving ? 'Creating…' : 'Create Plan'}</button>
        </div>
      </div>
    </div>
  );
}

// ── Conversion Orders Tab (embedded in Production Plan) ────────────────────

export function ConversionOrdersTab() {
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showManualPlan, setShowManualPlan] = useState(false);
  const [copyEditData, setCopyEditData] = useState<any>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const status = statusFilter === 'ALL' ? undefined : statusFilter;
      setOrders(await conversionApi.list(status));
    } catch { /* ignore */ }
    finally { setLoading(false); }
  }, [statusFilter]);

  useEffect(() => { load(); }, [load]);

  const handleCopyEdit = (data: any) => {
    // Transform detail data into prefill format for the modal
    const prefillData = {
      order: data.order,
      input_lots: data.input_lots?.map((l: any) => ({
        inventory_id: l.inventory_id, material_name: l.material_name,
        length_mm: l.length_mm, width_mm: l.width_mm, thickness_mm: l.thickness_mm,
        qty_pcs: l.qty_pcs || 1, qty_cft: l.qty_cft,
      })),
      steps: data.steps?.map((s: any, i: number) => {
        const lotIdx = data.input_lots?.findIndex((l: any) => l.id === s.input_lot_id) ?? 0;
        return {
          input_lot_index: Math.max(0, lotIdx), operation: s.operation,
          input_length_mm: s.input_length_mm, input_width_mm: s.input_width_mm,
          input_thickness_mm: s.input_thickness_mm, input_qty: s.input_qty,
          num_cuts: s.num_cuts || 0, kerf_loss_cft: s.kerf_loss_cft,
          size_waste_cft: s.size_waste_cft || 0, input_cft: s.input_cft || 0, output_cft: s.output_cft || 0,
        };
      }),
      output_pieces: data.output_pieces?.map((o: any) => {
        const stepIdx = data.steps?.findIndex((s: any) => s.id === o.step_id) ?? 0;
        const lotIdx = data.input_lots?.findIndex((l: any) => l.id === o.input_lot_id) ?? 0;
        return {
          step_index: Math.max(0, stepIdx), input_lot_index: Math.max(0, lotIdx),
          length_mm: o.length_mm, width_mm: o.width_mm, thickness_mm: o.thickness_mm,
          qty: o.qty, classification: o.classification, tag: o.tag || '',
          bom_piece_key: o.bom_piece_key || '', volume_cft: o.volume_cft,
        };
      }),
    };
    setCopyEditData(prefillData);
    setSelectedId(null);
    setShowManualPlan(true);
  };

  if (selectedId) {
    return <OrderDetail orderId={selectedId} onBack={() => { setSelectedId(null); load(); }} onCopyEdit={handleCopyEdit} />;
  }

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <div style={{ display: 'flex', gap: 6 }}>
          {STATUSES.map((s) => (
            <button key={s} onClick={() => setStatusFilter(s)}
              style={{
                padding: '5px 14px', fontSize: 12, borderRadius: 16, cursor: 'pointer',
                border: `1px solid ${statusFilter === s ? '#1d4ed8' : '#d1d5db'}`,
                background: statusFilter === s ? '#eff6ff' : '#fff',
                color: statusFilter === s ? '#1d4ed8' : '#6b7280',
                fontWeight: statusFilter === s ? 700 : 400,
              }}>
              {s === 'ALL' ? 'All' : s.replace('_', ' ')}
            </button>
          ))}
        </div>
      </div>

      <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 10, overflow: 'hidden' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <th style={th}>Order #</th><th style={th}>Status</th><th style={th}>Source</th>
              <th style={{ ...th, textAlign: 'right' }}>Input CFT</th>
              <th style={{ ...th, textAlign: 'right' }}>Output CFT</th>
              <th style={{ ...th, textAlign: 'right' }}>Waste %</th>
              <th style={{ ...th, textAlign: 'right' }}>Ops</th>
              <th style={th}>Created</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={8} style={{ textAlign: 'center', padding: 32, color: '#9ca3af' }}>Loading…</td></tr>
            ) : orders.length === 0 ? (
              <tr><td colSpan={8} style={{ textAlign: 'center', padding: 32, color: '#9ca3af' }}>No conversion orders found.</td></tr>
            ) : orders.map((o) => (
              <tr key={o.id} onClick={() => setSelectedId(o.id)} style={{ cursor: 'pointer', borderTop: '1px solid #f3f4f6' }}
                onMouseEnter={(e) => (e.currentTarget.style.background = '#f9fafb')}
                onMouseLeave={(e) => (e.currentTarget.style.background = '')}>
                <td style={{ ...td, fontWeight: 600 }}>{o.order_number}</td>
                <td style={td}><Badge status={o.status} /></td>
                <td style={{ ...td, fontSize: 11, color: '#6b7280' }}>{o.source}</td>
                <td style={{ ...td, textAlign: 'right' }}>{o.total_input_cft?.toFixed(2)}</td>
                <td style={{ ...td, textAlign: 'right' }}>{o.total_output_cft?.toFixed(2)}</td>
                <td style={{ ...td, textAlign: 'right', color: o.total_waste_pct > 25 ? '#dc2626' : '#16a34a', fontWeight: 600 }}>{o.total_waste_pct?.toFixed(1)}%</td>
                <td style={{ ...td, textAlign: 'right' }}>{o.total_operations}</td>
                <td style={{ ...td, fontSize: 11, color: '#9ca3af' }}>{o.created_at ? new Date(o.created_at).toLocaleDateString() : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {showManualPlan && (
        <ManualPlanModal onClose={() => { setShowManualPlan(false); setCopyEditData(null); }} onCreated={load} prefill={copyEditData || undefined} />
      )}
    </div>
  );
}

// Keep backward compat export for the standalone route (will be removed from nav)
export function ConversionOrdersPage() {
  return (
    <div style={{ padding: 24 }}>
      <h1 style={{ margin: '0 0 20px', fontSize: 22, fontWeight: 700 }}>Conversion Orders</h1>
      <ConversionOrdersTab />
    </div>
  );
}
