import React, { useEffect, useState, useCallback } from 'react';
import { pricingApi } from '../api/client';

const lbl: React.CSSProperties = { display: 'block', fontSize: 11, color: '#6b7280', marginBottom: 3, marginTop: 10, textTransform: 'uppercase', letterSpacing: '0.04em' };
const th: React.CSSProperties = { textAlign: 'left', padding: '9px 12px', fontSize: 11, color: '#6b7280', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em', background: '#f9fafb', borderBottom: '1px solid #e5e7eb' };
const td: React.CSSProperties = { padding: '8px 12px', fontSize: 13, borderBottom: '1px solid #f3f4f6' };
const btnPrimary: React.CSSProperties = { padding: '7px 16px', fontSize: 13, background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer' };

interface Props {
  mapping: { id: string; product_name: string; customer_name?: string };
  onClose: () => void;
}

export function PricingModal({ mapping, onClose }: Props) {
  const [pf, setPf] = useState<any>(null);
  const [calcResult, setCalcResult] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [calcError, setCalcError] = useState('');
  const inpSm: React.CSSProperties = { padding: '4px 7px', fontSize: 12, border: '1px solid #d1d5db', borderRadius: 4, boxSizing: 'border-box' as const };

  const runCalculate = useCallback(async () => {
    setCalcError('');
    try { setCalcResult(await pricingApi.calculate(mapping.id)); }
    catch (e: any) { setCalcError(e?.response?.data?.detail || 'Calculation failed — ensure species costs are configured and a BOM exists.'); }
  }, [mapping.id]);

  useEffect(() => {
    const init = async () => {
      const [d] = await Promise.all([pricingApi.getConfig(mapping.id), runCalculate()]);
      setPf({
        delivery_charge: d.config?.delivery_charge ?? 0,
        handling_charge: d.config?.handling_charge ?? 0,
        overhead_rs: d.config?.overhead_rs ?? 0,
        profit_pct: d.config?.profit_pct ?? 0,
      });
    };
    init();
  }, [mapping.id, runCalculate]);

  const upd = (k: string, v: any) => setPf((p: any) => ({ ...p, [k]: v }));

  const save = async () => {
    setSaving(true);
    try { await pricingApi.saveConfig(mapping.id, pf); await runCalculate(); }
    catch (e: any) { alert(e?.response?.data?.detail || 'Save failed'); }
    finally { setSaving(false); }
  };

  const BomPanel = ({ label, result }: { label: string; result: any }) => {
    const costPrice = result.subtotal ?? (result.material_cost + result.overhead_cost + result.delivery_charge + result.handling_charge);
    const salePrice = result.final_price;
    return (
      <div style={{ flex: 1, minWidth: 0, border: '1px solid #e5e7eb', borderRadius: 8, overflow: 'hidden' }}>
        <div style={{ background: '#1e3a5f', color: '#fff', padding: '8px 14px', fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em' }}>{label}</div>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11 }}>
          <thead>
            <tr style={{ background: '#f1f5f9' }}>
              <th style={{ ...th, fontSize: 10 }}>Material</th>
              <th style={{ ...th, fontSize: 10, textAlign: 'right' }}>Qty</th>
              <th style={{ ...th, fontSize: 10, textAlign: 'right' }}>CFT / SQFT</th>
              <th style={{ ...th, fontSize: 10, textAlign: 'right' }}>₹/Unit</th>
              <th style={{ ...th, fontSize: 10, textAlign: 'right' }}>Line Total</th>
            </tr>
          </thead>
          <tbody>
            {(result.lines || []).map((ln: any, i: number) => (
              <tr key={i} style={{ background: i % 2 === 0 ? '#fff' : '#f9fafb' }}>
                <td style={{ ...td, fontSize: 11, fontFamily: 'monospace', color: '#1d4ed8' }}>{ln.material_name || ln.material_id}</td>
                <td style={{ ...td, fontSize: 11, textAlign: 'right' }}>{ln.quantity}</td>
                <td style={{ ...td, fontSize: 11, textAlign: 'right' }}>{ln.cft > 0 ? ln.cft?.toFixed(4) : '—'}</td>
                <td style={{ ...td, fontSize: 11, textAlign: 'right' }}>₹{ln.cost_per_cft?.toFixed(2)}</td>
                <td style={{ ...td, fontSize: 11, textAlign: 'right', fontWeight: 600 }}>₹{ln.line_total?.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div style={{ background: '#f8fafc', borderTop: '2px solid #e5e7eb', padding: '10px 14px', fontSize: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3 }}>
            <span style={{ color: '#6b7280' }}>Material Cost</span><span>₹{result.material_cost?.toFixed(2)}</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3 }}>
            <span style={{ color: '#6b7280' }}>Overhead (₹)</span><span>₹{result.overhead_cost?.toFixed(2)}</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3 }}>
            <span style={{ color: '#6b7280' }}>Delivery Charge</span><span>₹{result.delivery_charge?.toFixed(2)}</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, paddingBottom: 6, borderBottom: '1px solid #e5e7eb' }}>
            <span style={{ color: '#6b7280' }}>Handling Charge</span><span>₹{result.handling_charge?.toFixed(2)}</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3, fontWeight: 700 }}>
            <span>Cost Price</span><span>₹{costPrice?.toFixed(2)}</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
            <span style={{ color: '#6b7280' }}>Profit ({result.profit_pct}%)</span>
            <span>₹{(salePrice - costPrice)?.toFixed(2)}</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', background: '#dcfce7', borderRadius: 6, padding: '6px 10px', fontWeight: 800, fontSize: 14, color: '#15803d' }}>
            <span>Sale Price</span><span>₹{salePrice?.toFixed(2)}</span>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div style={{ background: '#fff', borderRadius: 10, width: '95vw', maxWidth: 1100, maxHeight: '94vh', overflowY: 'auto', padding: 24, boxShadow: '0 20px 60px rgba(0,0,0,0.2)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
          <div style={{ fontSize: 15, fontWeight: 700 }}>Pricing Config — {mapping.product_name}</div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', fontSize: 18, cursor: 'pointer', color: '#6b7280' }}>✕</button>
        </div>
        {mapping.customer_name && (
          <div style={{ fontSize: 12, color: '#6b7280', marginBottom: 16 }}>{mapping.customer_name}</div>
        )}
        {!pf ? <div style={{ color: '#9ca3af', fontSize: 13 }}>Loading…</div> : (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 10, marginBottom: 8 }}>
              <div><label style={lbl}>Delivery Charge (₹)</label><input style={{ ...inpSm, width: '100%' }} type="number" value={pf.delivery_charge} onChange={(e) => upd('delivery_charge', parseFloat(e.target.value) || 0)} /></div>
              <div><label style={lbl}>Handling Charge (₹)</label><input style={{ ...inpSm, width: '100%' }} type="number" value={pf.handling_charge} onChange={(e) => upd('handling_charge', parseFloat(e.target.value) || 0)} /></div>
              <div><label style={lbl}>Overhead (₹)</label><input style={{ ...inpSm, width: '100%' }} type="number" value={pf.overhead_rs} onChange={(e) => upd('overhead_rs', parseFloat(e.target.value) || 0)} /></div>
              <div><label style={lbl}>Profit %</label><input style={{ ...inpSm, width: '100%' }} type="number" value={pf.profit_pct} onChange={(e) => upd('profit_pct', parseFloat(e.target.value) || 0)} /></div>
            </div>
            <div style={{ fontSize: 11, color: '#6b7280', marginBottom: 12 }}>
              Species costs (₹/CFT) are set in Master Data → Species tab and used automatically per BOM line.
            </div>
            <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
              <button onClick={save} disabled={saving} style={{ ...btnPrimary, padding: '6px 16px', fontSize: 13 }}>{saving ? 'Saving…' : 'Save'}</button>
            </div>
            {calcError && (
              <div style={{ color: '#dc2626', fontSize: 12, marginBottom: 10, background: '#fef2f2', border: '1px solid #fca5a5', borderRadius: 6, padding: '8px 12px' }}>{calcError}</div>
            )}
            {calcResult && (
              <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
                <BomPanel label="Standard BOM" result={calcResult.master} />
                {calcResult.delivery && <BomPanel label="Delivery BOM" result={calcResult.delivery} />}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
