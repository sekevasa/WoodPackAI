import React, { useEffect, useState, useCallback } from 'react';
import { mastersApi, importsApi, speciesApi, pricingApi, crmApi } from '../api/client';
import { PricingModal } from '../components/PricingModal';

// ── Shared error formatter ─────────────────────────────────────────────────
function formatApiError(e: any, fallback = 'Operation failed'): string {
  const detail = e?.response?.data?.detail;
  if (Array.isArray(detail)) return detail.map((d: any) => d.msg || JSON.stringify(d)).join('; ');
  return detail || e?.message || fallback;
}

// ── Shared styles ──────────────────────────────────────────────────────────
const inp: React.CSSProperties = { width: '100%', padding: '7px 10px', fontSize: 13, border: '1px solid #d1d5db', borderRadius: 6, boxSizing: 'border-box' };
const lbl: React.CSSProperties = { display: 'block', fontSize: 11, color: '#6b7280', marginBottom: 3, marginTop: 10, textTransform: 'uppercase', letterSpacing: '0.04em' };
const btnPrimary: React.CSSProperties = { padding: '7px 16px', fontSize: 13, background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer' };
const btnDanger: React.CSSProperties = { padding: '4px 10px', fontSize: 11, background: '#fef2f2', color: '#dc2626', border: '1px solid #fca5a5', borderRadius: 4, cursor: 'pointer' };
const btnEdit: React.CSSProperties = { padding: '4px 10px', fontSize: 11, background: '#eff6ff', color: '#2563eb', border: '1px solid #bfdbfe', borderRadius: 4, cursor: 'pointer' };
const btnGhost: React.CSSProperties = { padding: '7px 16px', fontSize: 13, background: '#f3f4f6', color: '#374151', border: '1px solid #d1d5db', borderRadius: 6, cursor: 'pointer' };
const th: React.CSSProperties = { textAlign: 'left', padding: '9px 12px', fontSize: 11, color: '#6b7280', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em', background: '#f9fafb', borderBottom: '1px solid #e5e7eb' };
const td: React.CSSProperties = { padding: '8px 12px', fontSize: 13, borderBottom: '1px solid #f3f4f6' };

function Row2({ children }: { children: React.ReactNode }) {
  return <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>{children}</div>;
}
function Row3({ children }: { children: React.ReactNode }) {
  return <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>{children}</div>;
}

function SectionHeader({ title, onAdd, search, onSearch }: { title: string; onAdd: () => void; search?: string; onSearch?: (v: string) => void }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, gap: 12 }}>
      <div style={{ fontSize: 15, fontWeight: 700 }}>{title}</div>
      {onSearch && (
        <input
          style={{ flex: 1, maxWidth: 320, padding: '6px 12px', fontSize: 13, border: '1px solid #d1d5db', borderRadius: 6, boxSizing: 'border-box' as const }}
          placeholder="Search…"
          value={search || ''}
          onChange={(e) => onSearch(e.target.value)}
        />
      )}
      <button onClick={onAdd} style={btnPrimary}>+ Add</button>
    </div>
  );
}

function FormBox({ title, onSave, onCancel, saving, children }: {
  title: string; onSave: () => void; onCancel: () => void; saving: boolean; children: React.ReactNode;
}) {
  return (
    <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: 16, marginBottom: 16 }}>
      <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>{title}</div>
      {children}
      <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
        <button onClick={onSave} disabled={saving} style={btnPrimary}>{saving ? 'Saving...' : 'Save'}</button>
        <button onClick={onCancel} style={btnGhost}>Cancel</button>
      </div>
    </div>
  );
}

// ── Shared species hook ────────────────────────────────────────────────────
function useSpecies() {
  const [species, setSpecies] = useState<any[]>([]);
  useEffect(() => { speciesApi.getSpecies().then(setSpecies).catch(() => {}); }, []);
  return species;
}

function materialCode(woodCode: string, l?: number, w?: number, t?: number, ht?: boolean) {
  const sc = woodCode || 'XX';
  const ls = l ? String(l).padStart(4, '0') : 'XXXX';
  const ws2 = w ? String(w).padStart(3, '0') : 'XXX';
  const ts = t ? String(t).padStart(3, '0') : 'XXX';
  return `${sc}-${ls}-${ws2}-${ts}-${ht ? 'HT' : 'NT'}`;
}

// ── SPECIES ────────────────────────────────────────────────────────────────
function SpeciesTab({ onSaved }: { onSaved?: () => void }) {
  const [rows, setRows] = useState<any[]>([]);
  const [editing, setEditing] = useState<any | null>(null);
  const [form, setForm] = useState<any>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  const load = useCallback(() => speciesApi.getSpecies().then(setRows), []);
  useEffect(() => { load(); }, [load]);

  const openAdd = () => { setForm({}); setEditing('new'); setError(''); };
  const openEdit = (r: any) => { setForm({ ...r }); setEditing(r.id); setError(''); };
  const close = () => { setEditing(null); setForm({}); setError(''); };

  const save = async () => {
    setSaving(true); setError('');
    try {
      if (editing === 'new') await speciesApi.createSpecies(form);
      else await speciesApi.updateSpecies(editing, form);
      await load(); close();
      onSaved?.();
    } catch (e: any) {
      setError(formatApiError(e, 'Save failed'));
    } finally { setSaving(false); }
  };

  const toggleActive = async (r: any) => {
    await speciesApi.toggleSpeciesActive(r.id);
    load();
  };

  const f = (k: string) => (e: any) => setForm((p: any) => ({ ...p, [k]: e.target.value }));

  return (
    <div>
      <SectionHeader title="Species / Wood Codes" onAdd={openAdd} search={search} onSearch={setSearch} />
      <div style={{ fontSize: 12, color: '#6b7280', marginBottom: 12 }}>
        Wood codes are used in material naming (e.g. <span style={{ fontFamily: 'monospace', color: '#1d4ed8' }}>PN-1200-075-050-HT</span>). All species dropdowns across the system use this list.
      </div>
      {editing && (
        <FormBox title={editing === 'new' ? 'New Species' : 'Edit Species'} onSave={save} onCancel={close} saving={saving}>
          {error && <div style={{ color: '#dc2626', fontSize: 12, marginBottom: 8 }}>{error}</div>}
          <Row3>
            <div>
              <label style={lbl}>Wood Code * (2–4 uppercase)</label>
              <input style={inp} value={form.wood_code || ''} onChange={f('wood_code')} placeholder="e.g. PN, TK, SP" maxLength={4} />
            </div>
            <div>
              <label style={lbl}>Common Name *</label>
              <input style={inp} value={form.common_name || ''} onChange={f('common_name')} placeholder="e.g. Pine" />
            </div>
            <div>
              <label style={lbl}>Scientific Name</label>
              <input style={inp} value={form.scientific_name || ''} onChange={f('scientific_name')} placeholder="e.g. Pinus sylvestris" />
            </div>
          </Row3>
          <Row2>
            <div>
              <label style={lbl}>Cost per Unit — NT (₹/CFT)</label>
              <input style={inp} type="number" value={form.cost_per_unit_nt ?? ''} onChange={(e) => setForm((p: any) => ({ ...p, cost_per_unit_nt: parseFloat(e.target.value) || 0 }))} placeholder="0.00" />
            </div>
            <div>
              <label style={lbl}>Cost per Unit — HT (₹/CFT)</label>
              <input style={inp} type="number" value={form.cost_per_unit_ht ?? ''} onChange={(e) => setForm((p: any) => ({ ...p, cost_per_unit_ht: parseFloat(e.target.value) || 0 }))} placeholder="0.00" />
            </div>
          </Row2>
        </FormBox>
      )}
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead><tr><th style={th}>Code</th><th style={th}>Common Name</th><th style={th}>Scientific Name</th><th style={th}>Cost/Unit NT (₹)</th><th style={th}>Cost/Unit HT (₹)</th><th style={th}></th></tr></thead>
        <tbody>
          {rows.filter((r) => { const s = search.toLowerCase(); return !s || r.wood_code?.toLowerCase().includes(s) || r.common_name?.toLowerCase().includes(s) || r.scientific_name?.toLowerCase().includes(s); }).map((r) => (
            <tr key={r.id} style={{ opacity: r.is_active ? 1 : 0.5 }}>
              <td style={td}><span style={{ fontFamily: 'monospace', fontWeight: 700, color: '#1d4ed8', fontSize: 14 }}>{r.wood_code}</span></td>
              <td style={td}>{r.common_name}</td>
              <td style={{ ...td, color: '#9ca3af', fontStyle: 'italic' }}>{r.scientific_name || '—'}</td>
              <td style={td}>{r.cost_per_unit_nt ? `₹${r.cost_per_unit_nt}` : '—'}</td>
              <td style={td}>{r.cost_per_unit_ht ? `₹${r.cost_per_unit_ht}` : '—'}</td>
              <td style={{ ...td, display: 'flex', gap: 6 }}>
                <button onClick={() => openEdit(r)} style={btnEdit}>Edit</button>
                <button onClick={() => toggleActive(r)}
                  style={{ padding: '4px 10px', fontSize: 11, borderRadius: 4, cursor: 'pointer', border: '1px solid', ...(r.is_active ? { background: '#fef9c3', color: '#92400e', borderColor: '#fde68a' } : { background: '#f0fdf4', color: '#16a34a', borderColor: '#bbf7d0' }) }}>
                  {r.is_active ? 'Disable' : 'Enable'}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ── DELIVERY BOM MODAL ────────────────────────────────────────────────────
function BomItemsTable({ items, calcFn }: { items: any[]; calcFn: (it: any) => { cft: number; cost: number } }) {
  if (!items.length) return <div style={{ fontSize: 12, color: '#9ca3af', padding: '8px 0' }}>No items.</div>;
  const typeOrder = (t: string) => { const u = (t || '').toUpperCase(); if (['LOG', 'TIMBER'].includes(u)) return 0; if (u === 'PLYWOOD') return 1; return 2; };
  const sorted = [...items].sort((a, b) => typeOrder(a.material_type) - typeOrder(b.material_type));
  const total = items.reduce((s: number, it: any) => s + (calcFn(it).cost || 0), 0);
  return (
    <div>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
        <thead><tr style={{ background: '#f1f5f9' }}>
          <th style={{ ...th, fontSize: 10 }}>Material</th>
          <th style={{ ...th, fontSize: 10 }}>Qty</th>
          <th style={{ ...th, fontSize: 10 }}>L</th>
          <th style={{ ...th, fontSize: 10 }}>W</th>
          <th style={{ ...th, fontSize: 10 }}>T</th>
          <th style={{ ...th, fontSize: 10 }}>HT</th>
          <th style={{ ...th, fontSize: 10 }}>CFT/SQFT</th>
          <th style={{ ...th, fontSize: 10, textAlign: 'right' }}>Cost</th>
        </tr></thead>
        <tbody>
          {sorted.map((it: any, idx: number) => {
            const mt = (it.material_type || '').toUpperCase();
            const isWood = ['LOG', 'TIMBER'].includes(mt);
            const isPlywood = mt === 'PLYWOOD';
            const isConsumable = mt === 'CONSUMABLE';
            const calc = calcFn(it);
            return (
              <tr key={idx} style={{ background: idx % 2 === 0 ? '#fff' : '#f9fafb' }}>
                <td style={{ ...td, fontSize: 11 }}>{it.material_name || it.material_id}</td>
                <td style={{ ...td, fontSize: 11 }}>{it.quantity}</td>
                <td style={{ ...td, fontSize: 11 }}>{isConsumable ? '' : (it.req_length_mm ?? '—')}</td>
                <td style={{ ...td, fontSize: 11 }}>{isConsumable ? '' : (it.req_width_mm ?? '—')}</td>
                <td style={{ ...td, fontSize: 11 }}>{(isConsumable || isPlywood) ? '' : (it.req_thickness_mm ?? '—')}</td>
                <td style={{ ...td, fontSize: 11 }}>{isWood ? (it.heat_treated ? <span style={{ color: '#16a34a', fontWeight: 600 }}>HT</span> : <span style={{ color: '#9ca3af' }}>NT</span>) : ''}</td>
                <td style={{ ...td, fontSize: 11 }}>{calc.cft ? calc.cft.toFixed(4) : ''}</td>
                <td style={{ ...td, fontSize: 11, textAlign: 'right', fontWeight: 600, color: '#15803d' }}>{calc.cost ? `₹${calc.cost.toFixed(2)}` : '₹0.00'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {total > 0 && <div style={{ textAlign: 'right', fontSize: 11, fontWeight: 700, color: '#15803d', marginTop: 4 }}>Total: ₹{total.toFixed(2)}</div>}
    </div>
  );
}

function DeliveryBomModal({ mapping, onClose }: { mapping: any; onClose: () => void }) {
  const [deliveryBom, setDeliveryBom] = useState<any>(null);
  const [masterBom, setMasterBom] = useState<any>(null);
  const [bf, setBf] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [copying, setCopying] = useState(false);
  const species = useSpecies();
  const [allMaterials, setAllMaterials] = useState<any[]>([]);
  const inpSm: React.CSSProperties = { padding: '4px 7px', fontSize: 12, border: '1px solid #d1d5db', borderRadius: 4, boxSizing: 'border-box' as const };

  useEffect(() => { mastersApi.getBomEligibleMaterials().then(setAllMaterials).catch(() => {}); }, []);

  // Client-side cost calculation for a delivery BOM item
  const calcItemCftCost = (it: any) => {
    const mt = (it.material_type || '').toUpperCase();
    const qty = it.quantity || 0;
    if (['LOG', 'TIMBER'].includes(mt)) {
      const l = it.req_length_mm || 0;
      const w = it.req_width_mm || 0;
      const t = it.req_thickness_mm || 0;
      const cft = (l && w && t) ? (l * w * t) / (304.8 ** 3) * qty : 0;
      // Find species rate from material's species field
      const mat = allMaterials.find((m: any) => m.id === it.material_id);
      const sp = mat?.species ? species.find((s: any) => s.wood_code === mat.species) : null;
      const rate = sp ? (it.heat_treated ? sp.cost_per_unit_ht : sp.cost_per_unit_nt) : 0;
      return { cft, cost: cft * (rate || 0) };
    }
    if (mt === 'PLYWOOD') {
      const l = it.req_length_mm || 0;
      const w = it.req_width_mm || 0;
      const sqft = (l && w) ? (l * w) / 92_900 * qty : 0;
      const mat = allMaterials.find((m: any) => m.id === it.material_id);
      return { cft: sqft, cost: sqft * (mat?.cost_per_unit || 0) };
    }
    // CONSUMABLE
    const mat = allMaterials.find((m: any) => m.id === it.material_id);
    return { cft: 0, cost: qty * (mat?.cost_per_unit || 0) };
  };

  const load = useCallback(async () => {
    const [d, m] = await Promise.all([
      pricingApi.getDeliveryBom(mapping.id),
      pricingApi.getMasterBom(mapping.id),
    ]);
    setDeliveryBom(d);
    setMasterBom(m);
    if (d.bom) setBf({ version: d.bom.version, notes: d.bom.notes || '', items: d.items.map((it: any) => ({
      ...it,
      unit: it.material_type === 'CONSUMABLE' ? 'NOS' : it.unit,
    })) });
    else setBf(null);
  }, [mapping.id]);

  useEffect(() => { load(); }, [load]);

  const copy = async () => {
    if (!window.confirm('This will overwrite the current delivery BOM with the standard BOM. Continue?')) return;
    setCopying(true);
    try { await pricingApi.copyBomToDelivery(mapping.id); await load(); }
    catch (e: any) { alert(formatApiError(e, 'Copy failed')); }
    finally { setCopying(false); }
  };

  const updItem = (idx: number, k: string, v: any) => setBf((p: any) => {
    const items = [...p.items]; items[idx] = { ...items[idx], [k]: v }; return { ...p, items };
  });

  const save = async () => {
    setSaving(true);
    try {
      const payload = {
        ...bf,
        items: (bf.items || []).map((it: any) => ({
          material_id: it.material_id,
          quantity: Math.round(Number(it.quantity) || 1),
          unit: it.material_type === 'CONSUMABLE' ? 'NOS' : it.unit,
          req_length_mm: it.req_length_mm != null ? Number(it.req_length_mm) : null,
          req_width_mm: it.req_width_mm != null ? Number(it.req_width_mm) : null,
          req_thickness_mm: it.req_thickness_mm != null ? Number(it.req_thickness_mm) : null,
          tolerance_pct: it.tolerance_pct ?? 2.0,
          notes: it.notes || null,
        })),
      };
      await pricingApi.updateDeliveryBom(mapping.id, payload); onClose();
    }
    catch (e: any) { alert(formatApiError(e, 'Save failed')); }
    finally { setSaving(false); }
  };

  const colStyle: React.CSSProperties = { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8 };
  const panelHdr: React.CSSProperties = { fontSize: 12, fontWeight: 700, color: '#374151', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 8, paddingBottom: 6, borderBottom: '2px solid #e5e7eb' };

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div style={{ background: '#fff', borderRadius: 10, width: '95vw', maxWidth: 1200, maxHeight: '92vh', display: 'flex', flexDirection: 'column', boxShadow: '0 20px 60px rgba(0,0,0,0.25)' }}>
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 24px', borderBottom: '1px solid #e5e7eb', flexShrink: 0 }}>
          <div style={{ fontSize: 15, fontWeight: 700 }}>Delivery BOM — {mapping.product_name}</div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <button onClick={copy} disabled={copying || !masterBom?.bom}
              style={{ ...btnGhost, padding: '5px 14px', fontSize: 12 }}>
              {copying ? 'Copying…' : deliveryBom?.bom ? 'Re-copy from Standard' : 'Copy Standard BOM'}
            </button>
            <button onClick={onClose} style={{ background: 'none', border: 'none', fontSize: 20, cursor: 'pointer', color: '#6b7280', lineHeight: 1 }}>✕</button>
          </div>
        </div>

        {/* Body */}
        {!deliveryBom ? (
          <div style={{ padding: 24, color: '#9ca3af', fontSize: 13 }}>Loading…</div>
        ) : (
          <div style={{ display: 'flex', gap: 0, flex: 1, overflow: 'hidden' }}>
            {/* LEFT — Standard BOM (read-only) */}
            <div style={{ ...colStyle, padding: '16px 20px', borderRight: '2px solid #e5e7eb', overflowY: 'auto', background: '#fafafa' }}>
              <div style={{ ...panelHdr, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>Standard BOM (read-only)</span>
                {masterBom?.items?.length > 0 && <span style={{ fontSize: 12, color: '#15803d', fontWeight: 700 }}>₹{(masterBom.items as any[]).reduce((s: number, it: any) => s + (calcItemCftCost(it).cost || 0), 0).toFixed(2)}</span>}
              </div>
              {!masterBom?.bom ? (
                <div style={{ fontSize: 12, color: '#9ca3af' }}>No standard BOM found for this product.</div>
              ) : (
                <>
                  <div style={{ fontSize: 11, color: '#6b7280', marginBottom: 8 }}>v{masterBom.bom.version}{masterBom.bom.notes ? ` — ${masterBom.bom.notes}` : ''}</div>
                  <BomItemsTable items={masterBom.items} calcFn={calcItemCftCost} />
                </>
              )}
            </div>

            {/* RIGHT — Delivery BOM (editable) */}
            <div style={{ ...colStyle, padding: '16px 20px', overflowY: 'auto' }}>
              <div style={{ ...panelHdr, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>Delivery BOM (editable)</span>
                {bf?.items && <span style={{ fontSize: 12, color: '#15803d', fontWeight: 700 }}>₹{(bf.items as any[]).reduce((s: number, it: any) => s + (calcItemCftCost(it).cost || 0), 0).toFixed(2)}</span>}
              </div>
              {!deliveryBom.bom ? (
                <div style={{ fontSize: 13, color: '#6b7280' }}>
                  No delivery BOM yet. Click "Copy Standard BOM" above to create one.
                </div>
              ) : (
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 8, marginBottom: 12 }}>
                    <div><label style={{ ...lbl, marginTop: 0 }}>Version</label><input style={{ ...inpSm, width: '100%' }} value={bf?.version || ''} onChange={(e) => setBf((p: any) => ({ ...p, version: e.target.value }))} /></div>
                    <div><label style={{ ...lbl, marginTop: 0 }}>Notes</label><input style={{ ...inpSm, width: '100%' }} value={bf?.notes || ''} onChange={(e) => setBf((p: any) => ({ ...p, notes: e.target.value }))} /></div>
                  </div>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, marginBottom: 8 }}>
                    <thead><tr style={{ background: '#f1f5f9' }}>
                      <th style={{ ...th, fontSize: 10 }}>Material</th>
                      <th style={{ ...th, fontSize: 10 }}>Qty</th>
                      <th style={{ ...th, fontSize: 10 }}>L</th>
                      <th style={{ ...th, fontSize: 10 }}>W</th>
                      <th style={{ ...th, fontSize: 10 }}>T</th>
                      <th style={{ ...th, fontSize: 10 }}>HT</th>
                      <th style={{ ...th, fontSize: 10 }}>CFT/SQFT</th>
                      <th style={{ ...th, fontSize: 10, textAlign: 'right' }}>Cost</th>
                    </tr></thead>
                    <tbody>
                      {[...(bf?.items || [])].sort((a: any, b: any) => {
                        const order = (t: string) => { const u = (t || '').toUpperCase(); if (['LOG', 'TIMBER'].includes(u)) return 0; if (u === 'PLYWOOD') return 1; return 2; };
                        return order(a.material_type) - order(b.material_type);
                      }).map((it: any) => {
                        const origIdx = (bf?.items || []).indexOf(it);
                        const matType = (it.material_type || '').toUpperCase();
                        const isWood = ['LOG', 'TIMBER'].includes(matType);
                        const isPlywood = matType === 'PLYWOOD';
                        const isConsumable = matType === 'CONSUMABLE';
                        const calc = calcItemCftCost(it);
                        return (
                        <tr key={origIdx}>
                          <td style={{ padding: '3px 6px' }}><span style={{ fontSize: 11, color: '#374151' }}>{it.material_name || it.material_id}</span></td>
                          <td style={{ padding: '3px 6px' }}><input style={{ ...inpSm, width: 50 }} type="number" min="1" step="1" value={it.quantity} onChange={(e) => updItem(origIdx, 'quantity', parseInt(e.target.value) || 1)} /></td>
                          <td style={{ padding: '3px 6px' }}>{isConsumable ? '' : <input style={{ ...inpSm, width: 55 }} type="number" value={it.req_length_mm ?? ''} onChange={(e) => updItem(origIdx, 'req_length_mm', e.target.value ? parseFloat(e.target.value) : null)} />}</td>
                          <td style={{ padding: '3px 6px' }}>{isConsumable ? '' : <input style={{ ...inpSm, width: 55 }} type="number" value={it.req_width_mm ?? ''} onChange={(e) => updItem(origIdx, 'req_width_mm', e.target.value ? parseFloat(e.target.value) : null)} />}</td>
                          <td style={{ padding: '3px 6px' }}>{(isConsumable || isPlywood) ? '' : <input style={{ ...inpSm, width: 55 }} type="number" value={it.req_thickness_mm ?? ''} onChange={(e) => updItem(origIdx, 'req_thickness_mm', e.target.value ? parseFloat(e.target.value) : null)} />}</td>
                          <td style={{ padding: '3px 6px' }}>{isWood ? <span style={{ fontSize: 11, fontWeight: 600, color: it.heat_treated ? '#16a34a' : '#9ca3af' }}>{it.heat_treated ? 'HT' : 'NT'}</span> : ''}</td>
                          <td style={{ padding: '3px 6px', fontSize: 11 }}>{calc.cft ? calc.cft.toFixed(4) : ''}</td>
                          <td style={{ padding: '3px 6px', fontSize: 11, textAlign: 'right', fontWeight: 600, color: '#15803d' }}>{calc.cost ? `₹${calc.cost.toFixed(2)}` : '₹0.00'}</td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  <button onClick={save} disabled={saving} style={{ ...btnPrimary, padding: '6px 16px', fontSize: 13 }}>{saving ? 'Saving…' : 'Save BOM'}</button>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ── PRODUCT MAPPINGS PANEL (inline, per customer) ─────────────────────────
function ProductMappingsPanel({ customerId, speciesVersion }: { customerId: string; speciesVersion?: number }) {
  const [mappings, setMappings] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [prices, setPrices] = useState<Record<string, any>>({});
  const [addingProduct, setAddingProduct] = useState(false);
  const [selectedProductId, setSelectedProductId] = useState('');
  const [pricingModal, setPricingModal] = useState<any | null>(null);
  const [bomModal, setBomModal] = useState<any | null>(null);
  const [error, setError] = useState('');
  const inpSm: React.CSSProperties = { padding: '4px 7px', fontSize: 12, border: '1px solid #d1d5db', borderRadius: 4, boxSizing: 'border-box' as const };

  const loadMappings = useCallback(async () => {
    const ms = await pricingApi.getMappings({ customer_id: customerId });
    setMappings(ms);
    // Load prices for all active mappings
    const priceMap: Record<string, any> = {};
    await Promise.all(ms.filter((m: any) => m.is_active).map(async (m: any) => {
      try { priceMap[m.id] = await pricingApi.calculate(m.id); } catch { /* no config yet */ }
    }));
    setPrices(priceMap);
  }, [customerId, speciesVersion]);

  useEffect(() => {
    loadMappings();
    mastersApi.getProducts().then(setProducts);
  }, [loadMappings]);

  const addMapping = async () => {
    if (!selectedProductId) return;
    setError('');
    try {
      await pricingApi.createMapping({ customer_id: customerId, product_id: selectedProductId });
      setAddingProduct(false); setSelectedProductId('');
      loadMappings();
    } catch (e: any) {
      setError(formatApiError(e, 'Failed to add product'));
    }
  };

  const toggleMapping = async (id: string) => {
    await pricingApi.toggleMappingActive(id);
    loadMappings();
  };

  const assignedIds = new Set(mappings.map((m) => m.product_id));
  const availableProducts = products.filter((p) => !assignedIds.has(p.id));

  return (
    <div style={{ padding: '12px 20px 16px', background: '#f0f9ff', borderTop: '1px solid #bae6fd' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: '#0369a1', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Products & Pricing</div>
        {!addingProduct && (
          <button onClick={() => setAddingProduct(true)} style={{ ...btnPrimary, padding: '3px 12px', fontSize: 11 }}>+ Add Product</button>
        )}
      </div>

      {addingProduct && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 10, background: '#fff', border: '1px solid #bae6fd', borderRadius: 6, padding: '6px 10px' }}>
          <select style={{ ...inpSm, flex: 1 }} value={selectedProductId} onChange={(e) => setSelectedProductId(e.target.value)}>
            <option value="">Select product…</option>
            {availableProducts.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <button onClick={addMapping} style={{ ...btnPrimary, padding: '3px 10px', fontSize: 11 }}>Add</button>
          <button onClick={() => { setAddingProduct(false); setSelectedProductId(''); }} style={{ ...btnGhost, padding: '3px 8px', fontSize: 11 }}>Cancel</button>
        </div>
      )}
      {error && <div style={{ color: '#dc2626', fontSize: 11, marginBottom: 6 }}>{error}</div>}

      {mappings.length === 0 ? (
        <div style={{ fontSize: 12, color: '#9ca3af' }}>No products assigned yet.</div>
      ) : (
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
          <thead>
            <tr>
              <th style={{ ...th, fontSize: 10 }}>Product</th>
              <th style={{ ...th, fontSize: 10 }}>Status</th>
              <th style={{ ...th, fontSize: 10 }}>Std Cost</th>
              <th style={{ ...th, fontSize: 10 }}>Std Sale Price</th>
              <th style={{ ...th, fontSize: 10 }}>Del Cost</th>
              <th style={{ ...th, fontSize: 10 }}>Del Sale Price</th>
              <th style={{ ...th, fontSize: 10 }}></th>
            </tr>
          </thead>
          <tbody>
            {mappings.map((m) => {
              const p = prices[m.id];
              const stdCost = p?.master?.subtotal;
              const stdSale = p?.master?.final_price;
              const delCost = p?.delivery?.subtotal;
              const delSale = p?.delivery?.final_price;
              return (
                <tr key={m.id} style={{ opacity: m.is_active ? 1 : 0.5 }}>
                  <td style={{ ...td, fontSize: 12, fontWeight: 600, color: m.is_active ? '#1d4ed8' : '#9ca3af' }}>{m.product_name}</td>
                  <td style={{ ...td, fontSize: 12 }}>
                    <span style={{ fontSize: 10, padding: '2px 7px', borderRadius: 10, background: m.is_active ? '#dcfce7' : '#f3f4f6', color: m.is_active ? '#16a34a' : '#6b7280', fontWeight: 600 }}>
                      {m.is_active ? 'Active' : 'Disabled'}
                    </span>
                  </td>
                  <td style={{ ...td, fontSize: 11, color: '#374151' }}>{stdCost != null ? `₹${stdCost.toFixed(2)}` : <span style={{ color: '#d1d5db' }}>—</span>}</td>
                  <td style={{ ...td, fontSize: 12, fontWeight: 700, color: '#15803d' }}>{stdSale != null ? `₹${stdSale.toFixed(2)}` : <span style={{ color: '#d1d5db', fontWeight: 400 }}>—</span>}</td>
                  <td style={{ ...td, fontSize: 11, color: '#374151' }}>{delCost != null ? `₹${delCost.toFixed(2)}` : <span style={{ color: '#d1d5db' }}>—</span>}</td>
                  <td style={{ ...td, fontSize: 12, fontWeight: 700, color: '#15803d' }}>{delSale != null ? `₹${delSale.toFixed(2)}` : <span style={{ color: '#d1d5db', fontWeight: 400 }}>—</span>}</td>
                  <td style={{ ...td, display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                    <button onClick={() => setPricingModal(m)} style={{ ...btnEdit, fontSize: 10, padding: '3px 8px' }}>Pricing Config</button>
                    <button onClick={() => setBomModal(m)} style={{ ...btnEdit, fontSize: 10, padding: '3px 8px' }}>Delivery BOM</button>
                    <button onClick={() => toggleMapping(m.id)}
                      style={{ padding: '3px 8px', fontSize: 10, borderRadius: 4, cursor: 'pointer', border: '1px solid', ...(m.is_active ? { background: '#fef9c3', color: '#92400e', borderColor: '#fde68a' } : { background: '#f0fdf4', color: '#16a34a', borderColor: '#bbf7d0' }) }}>
                      {m.is_active ? 'Disable' : 'Enable'}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      {pricingModal && <PricingModal mapping={pricingModal} onClose={() => { setPricingModal(null); loadMappings(); }} />}
      {bomModal && <DeliveryBomModal mapping={bomModal} onClose={() => setBomModal(null)} />}
    </div>
  );
}



// ── CRM inline panels (used inside CustomersTab expanded rows) ────────────
const INDIAN_STATES = ['Andhra Pradesh','Arunachal Pradesh','Assam','Bihar','Chhattisgarh','Goa','Gujarat','Haryana','Himachal Pradesh','Jharkhand','Karnataka','Kerala','Madhya Pradesh','Maharashtra','Manipur','Meghalaya','Mizoram','Nagaland','Odisha','Punjab','Rajasthan','Sikkim','Tamil Nadu','Telangana','Tripura','Uttar Pradesh','Uttarakhand','West Bengal','Delhi','Jammu & Kashmir','Ladakh','Puducherry'];

function CrmContactsPanel({ entityId, roles }: { entityId: string; roles: any[] }) {
  const [contacts, setContacts] = useState<any[]>([]);
  const [form, setForm] = useState<any>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const load = useCallback(() => crmApi.listContacts('CUSTOMER', entityId).then(setContacts), [entityId]);
  useEffect(() => { load(); }, [load]);
  const save = async () => {
    const payload = { ...form, entity_type: 'CUSTOMER', entity_id: entityId };
    if (editingId === 'new') await crmApi.createContact(payload);
    else await crmApi.updateContact(editingId!, payload);
    setEditingId(null); setForm({}); load();
  };
  const f = (k: string) => (e: any) => setForm((p: any) => ({ ...p, [k]: e.target.value }));
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
        <div style={{ fontSize: 12, fontWeight: 700 }}>Contacts</div>
        <button onClick={() => { setForm({}); setEditingId('new'); }} style={{ ...btnEdit, fontSize: 11, padding: '3px 8px' }}>+ Add</button>
      </div>
      {editingId && (
        <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 6, padding: 10, marginBottom: 8 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
            <div><label style={lbl}>First Name *</label><input style={inp} value={form.first_name || ''} onChange={f('first_name')} /></div>
            <div><label style={lbl}>Last Name</label><input style={inp} value={form.last_name || ''} onChange={f('last_name')} /></div>
            <div><label style={lbl}>Role</label>
              <select style={inp} value={form.role || ''} onChange={f('role')}>
                <option value="">Select…</option>
                {roles.map((r) => <option key={r.id} value={r.name}>{r.name}</option>)}
              </select>
            </div>
            <div><label style={lbl}>Email</label><input style={inp} value={form.email || ''} onChange={f('email')} /></div>
            <div><label style={lbl}>Phone</label><input style={inp} value={form.phone || ''} onChange={f('phone')} /></div>
            <div><label style={lbl}>WhatsApp</label><input style={inp} value={form.whatsapp || ''} onChange={f('whatsapp')} /></div>
          </div>
          <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 4, marginTop: 6 }}>
            <input type="checkbox" checked={!!form.is_primary} onChange={(e) => setForm((p: any) => ({ ...p, is_primary: e.target.checked }))} />
            Primary contact (To field in emails)
          </label>
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button onClick={save} style={{ ...btnPrimary, padding: '4px 12px', fontSize: 12 }}>Save</button>
            <button onClick={() => { setEditingId(null); setForm({}); }} style={{ ...btnGhost, padding: '4px 10px', fontSize: 12 }}>Cancel</button>
          </div>
        </div>
      )}
      {contacts.length === 0 && !editingId && <div style={{ fontSize: 12, color: '#9ca3af' }}>No contacts yet.</div>}
      {contacts.map((c) => (
        <div key={c.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '5px 8px', background: c.is_primary ? '#eff6ff' : '#f9fafb', borderRadius: 5, marginBottom: 3, border: `1px solid ${c.is_primary ? '#bfdbfe' : '#e5e7eb'}` }}>
          <div>
            <span style={{ fontWeight: 600, fontSize: 13 }}>{c.first_name} {c.last_name || ''}</span>
            {c.role && <span style={{ fontSize: 11, color: '#6b7280', marginLeft: 6 }}>{c.role}</span>}
            {c.is_primary && <span style={{ fontSize: 10, background: '#2563eb', color: '#fff', borderRadius: 8, padding: '1px 5px', marginLeft: 6 }}>Primary</span>}
            <div style={{ fontSize: 11, color: '#6b7280' }}>{[c.email, c.phone, c.whatsapp && `WA:${c.whatsapp}`].filter(Boolean).join(' · ')}</div>
          </div>
          <button onClick={() => { setForm({ ...c }); setEditingId(c.id); }} style={{ ...btnEdit, fontSize: 10, padding: '2px 7px' }}>Edit</button>
        </div>
      ))}
    </div>
  );
}

function CrmLocationsPanel({ entityId }: { entityId: string }) {
  const [locations, setLocations] = useState<any[]>([]);
  const [form, setForm] = useState<any>({ location_type: 'COMMUNICATION', country: 'India' });
  const [editingId, setEditingId] = useState<string | null>(null);
  const load = useCallback(() => crmApi.listLocations('CUSTOMER', entityId).then(setLocations), [entityId]);
  useEffect(() => { load(); }, [load]);
  const save = async () => {
    const payload = { ...form, entity_type: 'CUSTOMER', entity_id: entityId };
    if (editingId === 'new') await crmApi.createLocation(payload);
    else await crmApi.updateLocation(editingId!, payload);
    setEditingId(null); setForm({ location_type: 'COMMUNICATION', country: 'India' }); load();
  };
  const f = (k: string) => (e: any) => setForm((p: any) => ({ ...p, [k]: e.target.value }));
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
        <div style={{ fontSize: 12, fontWeight: 700 }}>Locations</div>
        <button onClick={() => { setForm({ location_type: 'COMMUNICATION', country: 'India' }); setEditingId('new'); }} style={{ ...btnEdit, fontSize: 11, padding: '3px 8px' }}>+ Add</button>
      </div>
      {editingId && (
        <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 6, padding: 10, marginBottom: 8 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <div><label style={lbl}>Type</label>
              <select style={inp} value={form.location_type} onChange={f('location_type')}>
                <option value="COMMUNICATION">Communication</option>
                <option value="DELIVERY">Delivery</option>
              </select>
            </div>
            <div><label style={lbl}>Label</label><input style={inp} value={form.label || ''} onChange={f('label')} placeholder="e.g. Head Office" /></div>
            <div style={{ gridColumn: '1/-1' }}><label style={lbl}>Address Line 1</label><input style={inp} value={form.address_line1 || ''} onChange={f('address_line1')} /></div>
            <div><label style={lbl}>City</label><input style={inp} value={form.city || ''} onChange={f('city')} /></div>
            <div><label style={lbl}>State</label>
              <select style={inp} value={form.state || ''} onChange={f('state')}>
                <option value="">Select…</option>
                {INDIAN_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div><label style={lbl}>Pincode</label><input style={inp} value={form.pincode || ''} onChange={f('pincode')} /></div>
          </div>
          <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 4, marginTop: 6 }}>
            <input type="checkbox" checked={!!form.is_primary} onChange={(e) => setForm((p: any) => ({ ...p, is_primary: e.target.checked }))} />
            Primary for this type
          </label>
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button onClick={save} style={{ ...btnPrimary, padding: '4px 12px', fontSize: 12 }}>Save</button>
            <button onClick={() => setEditingId(null)} style={{ ...btnGhost, padding: '4px 10px', fontSize: 12 }}>Cancel</button>
          </div>
        </div>
      )}
      {['COMMUNICATION', 'DELIVERY'].map((type) => {
        const locs = locations.filter((l) => l.location_type === type);
        return (
          <div key={type} style={{ marginBottom: 6 }}>
            <div style={{ fontSize: 11, fontWeight: 600, color: '#6b7280', marginBottom: 3 }}>{type}</div>
            {locs.length === 0 && <div style={{ fontSize: 11, color: '#9ca3af' }}>None added.</div>}
            {locs.map((l) => (
              <div key={l.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '4px 8px', background: l.is_primary ? '#f0fdf4' : '#f9fafb', borderRadius: 4, marginBottom: 2, border: `1px solid ${l.is_primary ? '#bbf7d0' : '#e5e7eb'}`, fontSize: 12 }}>
                <span>{l.label ? `${l.label}: ` : ''}{[l.address_line1, l.city, l.state, l.pincode].filter(Boolean).join(', ')}{l.is_primary && <span style={{ fontSize: 10, background: '#16a34a', color: '#fff', borderRadius: 8, padding: '1px 5px', marginLeft: 5 }}>Primary</span>}</span>
                <button onClick={() => { setForm({ ...l }); setEditingId(l.id); }} style={{ ...btnEdit, fontSize: 10, padding: '2px 7px' }}>Edit</button>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

function CrmPreferredProductsPanel({ customerId, products }: { customerId: string; products: any[] }) {
  const [items, setItems] = useState<any[]>([]);
  const [form, setForm] = useState<any>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const load = useCallback(() => crmApi.listPreferredProducts(customerId).then(setItems), [customerId]);
  useEffect(() => { load(); }, [load]);
  const save = async () => {
    const payload = { ...form, customer_id: customerId };
    if (editingId === 'new') await crmApi.createPreferredProduct(payload);
    else await crmApi.updatePreferredProduct(editingId!, payload);
    setEditingId(null); setForm({}); load();
  };
  const f = (k: string) => (e: any) => setForm((p: any) => ({ ...p, [k]: e.target.value }));
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
        <div style={{ fontSize: 12, fontWeight: 700 }}>Preferred Products</div>
        <button onClick={() => { setForm({}); setEditingId('new'); }} style={{ ...btnEdit, fontSize: 11, padding: '3px 8px', color: '#7c3aed', borderColor: '#e9d5ff', background: '#fdf4ff' }}>+ Add</button>
      </div>
      {editingId && (
        <div style={{ background: '#fdf4ff', border: '1px solid #e9d5ff', borderRadius: 6, padding: 10, marginBottom: 8 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
            <div><label style={lbl}>Product</label>
              <select style={inp} value={form.product_id || ''} onChange={f('product_id')}>
                <option value="">Select or describe…</option>
                {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            <div><label style={lbl}>Description</label><input style={inp} value={form.product_description || ''} onChange={f('product_description')} /></div>
            <div><label style={lbl}>Target Price (₹/unit)</label><input style={inp} type="number" value={form.target_price || ''} onChange={f('target_price')} /></div>
            <div><label style={lbl}>Est. Monthly Qty</label><input style={inp} type="number" value={form.estimated_monthly_qty || ''} onChange={f('estimated_monthly_qty')} /></div>
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button onClick={save} style={{ ...btnPrimary, padding: '4px 12px', fontSize: 12 }}>Save</button>
            <button onClick={() => setEditingId(null)} style={{ ...btnGhost, padding: '4px 10px', fontSize: 12 }}>Cancel</button>
          </div>
        </div>
      )}
      {items.map((pp) => (
        <div key={pp.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '5px 8px', background: '#fdf4ff', borderRadius: 4, marginBottom: 3, border: '1px solid #e9d5ff', fontSize: 12 }}>
          <span><strong>{pp.product_name || pp.product_description || '—'}</strong>{pp.target_price && <span style={{ color: '#7c3aed', marginLeft: 8 }}>₹{pp.target_price}/unit</span>}{pp.estimated_monthly_qty && <span style={{ color: '#6b7280', marginLeft: 8 }}>{pp.estimated_monthly_qty}/mo</span>}</span>
          <div style={{ display: 'flex', gap: 4 }}>
            <button onClick={() => { setForm({ ...pp }); setEditingId(pp.id); }} style={{ ...btnEdit, fontSize: 10, padding: '2px 7px', color: '#7c3aed', borderColor: '#e9d5ff', background: '#fdf4ff' }}>Edit</button>
            <button onClick={async () => { await crmApi.deletePreferredProduct(pp.id); load(); }} style={{ ...btnDanger, fontSize: 10, padding: '2px 7px' }}>Remove</button>
          </div>
        </div>
      ))}
      {items.length === 0 && !editingId && <div style={{ fontSize: 12, color: '#9ca3af' }}>No preferred products yet.</div>}
    </div>
  );
}

function CrmResearchPanel({ customerId }: { customerId: string }) {
  const [data, setData] = useState<any>(null);
  const [running, setRunning] = useState(false);
  const load = useCallback(() => crmApi.getResearch(customerId).then(setData), [customerId]);
  useEffect(() => { load(); }, [load]);
  const run = async () => {
    setRunning(true);
    try { await crmApi.runResearch(customerId); await load(); }
    finally { setRunning(false); }
  };
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
        <div style={{ fontSize: 12, fontWeight: 700 }}>Company Research</div>
        <button onClick={run} disabled={running} style={{ ...btnEdit, fontSize: 11, padding: '3px 8px', color: '#d97706', borderColor: '#fde68a', background: '#fffbeb' }}>
          {running ? 'Researching…' : '🔍 Run Research'}
        </button>
      </div>
      {data?.company_profile && (
        <div style={{ background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 6, padding: 10, fontSize: 13, marginBottom: 8, lineHeight: 1.6 }}>
          <div style={{ fontSize: 11, fontWeight: 600, color: '#92400e', marginBottom: 3 }}>Company Profile</div>
          {data.company_profile}
          {data.last_researched_at && <div style={{ fontSize: 10, color: '#9ca3af', marginTop: 3 }}>Updated: {new Date(data.last_researched_at).toLocaleDateString()}</div>}
        </div>
      )}
      {data?.notes?.slice(0, 2).map((n: any) => (
        <div key={n.id} style={{ background: '#f9fafb', border: '1px solid #e5e7eb', borderRadius: 4, padding: '5px 8px', marginBottom: 3, fontSize: 12 }}>
          <div style={{ fontSize: 10, color: '#9ca3af' }}>{n.researched_at ? new Date(n.researched_at).toLocaleString() : ''}</div>
          <div style={{ color: '#374151', maxHeight: 60, overflow: 'hidden' }}>{n.content.slice(0, 200)}{n.content.length > 200 ? '…' : ''}</div>
        </div>
      ))}
      {!data?.company_profile && !data?.notes?.length && (
        <div style={{ fontSize: 12, color: '#9ca3af' }}>No research yet. Click "Run Research" to gather company information.</div>
      )}
    </div>
  );
}

// ── CUSTOMERS (with CRM features: Leads, Contacts, Locations, Research) ───
function CustomersTab({ speciesVersion }: { speciesVersion?: number }) {
  const [rows, setRows] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [contactRoles, setContactRoles] = useState<any[]>([]);
  const [editing, setEditing] = useState<any | null>(null);
  const [form, setForm] = useState<any>({ entity_type: 'CUSTOMER', lead_status: 'ACTIVE', research_frequency: 'MONTHLY', followup_frequency_days: 7, max_followups: 3 });
  const [saving, setSaving] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [expandedTab, setExpandedTab] = useState<Record<string, string>>({});
  const [filterType, setFilterType] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [search, setSearch] = useState('');
  const importRef = React.useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);

  const load = useCallback(async () => {
    const params: any = {};
    if (filterType) params.entity_type = filterType;
    if (filterStatus) params.lead_status = filterStatus;
    const [c, p, r] = await Promise.all([
      filterType || filterStatus ? crmApi.listLeads(params) : mastersApi.getCustomers(),
      mastersApi.getProducts(),
      crmApi.listContactRoles(),
    ]);
    setRows(c); setProducts(p); setContactRoles(r);
  }, [filterType, filterStatus]);

  useEffect(() => { load(); }, [load]);

  const openAdd = () => {
    setForm({ entity_type: 'CUSTOMER', lead_status: 'ACTIVE', research_frequency: 'MONTHLY', followup_frequency_days: 7, max_followups: 3 });
    setEditing('new'); setExpandedId(null);
  };
  const openEdit = (r: any) => { setForm({ ...r }); setEditing(r.id); setExpandedId(null); };
  const close = () => { setEditing(null); setForm({}); };

  const save = async () => {
    setSaving(true);
    try {
      if (editing === 'new') {
        if (form.entity_type === 'LEAD') await crmApi.createLead(form);
        else await mastersApi.createCustomer(form);
      } else {
        await crmApi.updateLead(editing, form);
      }
      await load(); close();
    } catch (e: any) {
      alert(formatApiError(e, 'Save failed'));
    } finally { setSaving(false); }
  };

  const toggleActive = async (r: any) => {
    await mastersApi.toggleCustomerActive(r.id);
    load();
  };

  const convertToCustomer = async (id: string) => {
    await crmApi.convertLead(id);
    load();
  };

  const doImport = async (file: File) => {
    setImporting(true);
    try {
      const res = await crmApi.bulkImportLeads(file);
      alert(`Imported ${res.created} leads.${res.errors?.length ? ` ${res.errors.length} errors.` : ''}`);
      load();
    } finally { setImporting(false); }
  };

  const f = (k: string) => (e: any) => setForm((p: any) => ({ ...p, [k]: e.target.value }));
  const tabFor = (id: string) => expandedTab[id] || 'products';
  const setTab = (id: string, tab: string) => setExpandedTab((p) => ({ ...p, [id]: tab }));

  const typeColor = (t: string) => t === 'LEAD'
    ? { bg: '#fffbeb', color: '#92400e', border: '#fde68a' }
    : { bg: '#f0fdf4', color: '#15803d', border: '#bbf7d0' };

  return (
    <div>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
        <div style={{ fontSize: 15, fontWeight: 700 }}>Customers & Leads</div>
        <div style={{ display: 'flex', gap: 8 }}>
          <input ref={importRef} type="file" accept=".csv" style={{ display: 'none' }}
            onChange={(e) => { const f = e.target.files?.[0]; if (f) doImport(f); e.target.value = ''; }} />
          <button onClick={() => importRef.current?.click()} disabled={importing}
            style={{ ...btnGhost, padding: '5px 12px', fontSize: 12 }}>
            {importing ? 'Importing…' : '📥 Import CSV'}
          </button>
          <button onClick={openAdd} style={btnPrimary}>+ Add</button>
        </div>
      </div>

      {/* Filters */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        <input style={{ flex: 1, maxWidth: 240, padding: '6px 12px', fontSize: 13, border: '1px solid #d1d5db', borderRadius: 6, boxSizing: 'border-box' as const }} placeholder="Search…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select style={{ ...inp, width: 140, marginTop: 0 }} value={filterType} onChange={(e) => setFilterType(e.target.value)}>
          <option value="">All types</option>
          <option value="LEAD">Leads only</option>
          <option value="CUSTOMER">Customers only</option>
        </select>
        <select style={{ ...inp, width: 160, marginTop: 0 }} value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)}>
          <option value="">All statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="INACTIVE">Inactive</option>
          <option value="CONVERTED">Converted</option>
        </select>
      </div>

      {/* Add/Edit form */}
      {editing && (
        <FormBox title={editing === 'new' ? 'New Customer / Lead' : 'Edit'} onSave={save} onCancel={close} saving={saving}>
          <Row3>
            <div><label style={lbl}>Name *</label><input style={inp} value={form.name || ''} onChange={f('name')} /></div>
            <div>
              <label style={lbl}>Type</label>
              <select style={inp} value={form.entity_type || 'CUSTOMER'} onChange={f('entity_type')}>
                <option value="CUSTOMER">Customer</option>
                <option value="LEAD">Lead</option>
              </select>
            </div>
            <div><label style={lbl}>GST Number</label><input style={inp} value={form.gst_number || ''} onChange={f('gst_number')} /></div>
          </Row3>
          <Row3>
            <div><label style={lbl}>Email</label><input style={inp} value={form.email || ''} onChange={f('email')} /></div>
            <div><label style={lbl}>Phone</label><input style={inp} value={form.phone || ''} onChange={f('phone')} /></div>
            <div><label style={lbl}>Contact Person</label><input style={inp} value={form.contact_person || ''} onChange={f('contact_person')} /></div>
          </Row3>
          <Row3>
            <div><label style={lbl}>Current Supplier</label><input style={inp} value={form.current_supplier || ''} onChange={f('current_supplier')} /></div>
            <div><label style={lbl}>Annual Spend Est. (₹)</label><input style={inp} type="number" value={form.annual_spend_estimate || ''} onChange={f('annual_spend_estimate')} /></div>
            <div>
              <label style={lbl}>Research Frequency</label>
              <select style={inp} value={form.research_frequency || 'MONTHLY'} onChange={f('research_frequency')}>
                <option value="MONTHLY">Monthly</option>
                <option value="QUARTERLY">Quarterly</option>
              </select>
            </div>
          </Row3>
          <Row2>
            <div><label style={lbl}>Follow-up Every (days)</label><input style={inp} type="number" value={form.followup_frequency_days || 7} onChange={f('followup_frequency_days')} /></div>
            <div><label style={lbl}>Max Follow-ups</label><input style={inp} type="number" value={form.max_followups || 3} onChange={f('max_followups')} /></div>
          </Row2>
        </FormBox>
      )}

      {/* Table */}
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr>
            <th style={th}>Name</th>
            <th style={th}>Type</th>
            <th style={th}>GST</th>
            <th style={th}>Contact</th>
            <th style={th}>Phone / Email</th>
            <th style={th}></th>
          </tr>
        </thead>
        <tbody>
          {rows.filter((r) => { const s = search.toLowerCase(); return !s || r.name?.toLowerCase().includes(s) || r.email?.toLowerCase().includes(s) || r.phone?.toLowerCase().includes(s) || r.gst_number?.toLowerCase().includes(s) || r.contact_person?.toLowerCase().includes(s); }).map((r) => {
            const tc = typeColor(r.entity_type || 'CUSTOMER');
            const isExpanded = expandedId === r.id;
            return (
              <React.Fragment key={r.id}>
                <tr style={{ opacity: r.is_active ? 1 : 0.5 }}>
                  <td style={td}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontWeight: 600 }}>{r.name}</span>
                      {!r.is_active && <span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 8, background: '#f3f4f6', color: '#9ca3af', fontWeight: 600 }}>Disabled</span>}
                    </div>
                    {r.current_supplier && <div style={{ fontSize: 11, color: '#9ca3af' }}>Supplier: {r.current_supplier}</div>}
                  </td>
                  <td style={td}>
                    <span style={{ fontSize: 11, padding: '2px 7px', borderRadius: 10, background: tc.bg, color: tc.color, border: `1px solid ${tc.border}`, fontWeight: 700 }}>
                      {r.entity_type || 'CUSTOMER'}
                    </span>
                  </td>
                  <td style={{ ...td, color: '#6b7280' }}>{r.gst_number || '—'}</td>
                  <td style={td}>{r.contact_person || '—'}</td>
                  <td style={td}>
                    <div style={{ fontSize: 12 }}>{r.phone || '—'}</div>
                    <div style={{ fontSize: 11, color: '#9ca3af' }}>{r.email || '—'}</div>
                  </td>
                  <td style={{ ...td, display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                    <button onClick={() => openEdit(r)} style={btnEdit}>Edit</button>
                    <button onClick={() => { setExpandedId(isExpanded ? null : r.id); }}
                      style={{ ...btnEdit, background: isExpanded ? '#e0f2fe' : '#eff6ff', color: '#0369a1', borderColor: '#7dd3fc', fontSize: 11 }}>
                      {isExpanded ? '▲' : '▼'} Details
                    </button>
                    {(r.entity_type === 'LEAD') && (
                      <button onClick={() => convertToCustomer(r.id)}
                        style={{ padding: '4px 8px', fontSize: 11, background: '#f0fdf4', color: '#16a34a', border: '1px solid #bbf7d0', borderRadius: 4, cursor: 'pointer' }}>
                        Convert
                      </button>
                    )}
                    <button onClick={() => toggleActive(r)}
                      style={{ padding: '4px 10px', fontSize: 11, borderRadius: 4, cursor: 'pointer', border: '1px solid', ...(r.is_active ? { background: '#fef9c3', color: '#92400e', borderColor: '#fde68a' } : { background: '#f0fdf4', color: '#16a34a', borderColor: '#bbf7d0' }) }}>
                      {r.is_active ? 'Disable' : 'Enable'}
                    </button>
                  </td>
                </tr>

                {isExpanded && (
                  <tr>
                    <td colSpan={6} style={{ padding: 0, background: '#f8fafc', borderBottom: '2px solid #e5e7eb' }}>
                      <div style={{ padding: '12px 20px' }}>
                        {/* Sub-tabs */}
                        <div style={{ display: 'flex', gap: 0, borderBottom: '1px solid #e5e7eb', marginBottom: 12 }}>
                          {['products', 'contacts', 'locations', 'preferred', 'research'].map((tab) => (
                            <button key={tab} onClick={() => setTab(r.id, tab)}
                              style={{ padding: '5px 12px', fontSize: 12, fontWeight: tabFor(r.id) === tab ? 700 : 400, color: tabFor(r.id) === tab ? '#1d4ed8' : '#6b7280', background: 'transparent', border: 'none', borderBottom: tabFor(r.id) === tab ? '2px solid #1d4ed8' : '2px solid transparent', cursor: 'pointer', textTransform: 'capitalize' }}>
                              {tab === 'preferred' ? 'Preferred Products' : tab}
                            </button>
                          ))}
                        </div>
                        {tabFor(r.id) === 'products' && <ProductMappingsPanel customerId={r.id} speciesVersion={speciesVersion} />}
                        {tabFor(r.id) === 'contacts' && <CrmContactsPanel entityId={r.id} roles={contactRoles} />}
                        {tabFor(r.id) === 'locations' && <CrmLocationsPanel entityId={r.id} />}
                        {tabFor(r.id) === 'preferred' && <CrmPreferredProductsPanel customerId={r.id} products={products} />}
                        {tabFor(r.id) === 'research' && <CrmResearchPanel customerId={r.id} />}
                      </div>
                    </td>
                  </tr>
                )}
              </React.Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ── SUPPLIERS ──────────────────────────────────────────────────────────────
function SuppliersTab() {
  const [rows, setRows] = useState<any[]>([]);
  const [editing, setEditing] = useState<any | null>(null);
  const [form, setForm] = useState<any>({});
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');

  const load = useCallback(() => mastersApi.getSuppliers().then(setRows), []);
  useEffect(() => { load(); }, [load]);

  const openAdd = () => { setForm({ is_preferred: false }); setEditing('new'); };
  const openEdit = (r: any) => { setForm({ ...r }); setEditing(r.id); };
  const close = () => { setEditing(null); setForm({}); };

  const save = async () => {
    setSaving(true);
    try {
      if (editing === 'new') await mastersApi.createSupplier(form);
      else await mastersApi.updateSupplier(editing, form);
      await load(); close();
    } finally { setSaving(false); }
  };

  const toggleActive = async (r: any) => {
    await mastersApi.toggleSupplierActive(r.id);
    load();
  };

  const f = (k: string) => (e: any) => setForm((p: any) => ({ ...p, [k]: e.target.value }));

  return (
    <div>
      <SectionHeader title="Suppliers" onAdd={openAdd} search={search} onSearch={setSearch} />
      {editing && (
        <FormBox title={editing === 'new' ? 'New Supplier' : 'Edit Supplier'} onSave={save} onCancel={close} saving={saving}>
          <Row2>
            <div><label style={lbl}>Name *</label><input style={inp} value={form.name || ''} onChange={f('name')} /></div>
            <div><label style={lbl}>GST Number</label><input style={inp} value={form.gst_number || ''} onChange={f('gst_number')} /></div>
          </Row2>
          <Row2>
            <div><label style={lbl}>Email</label><input style={inp} value={form.email || ''} onChange={f('email')} /></div>
            <div><label style={lbl}>Phone</label><input style={inp} value={form.phone || ''} onChange={f('phone')} /></div>
          </Row2>
          <Row2>
            <div><label style={lbl}>Contact Person</label><input style={inp} value={form.contact_person || ''} onChange={f('contact_person')} /></div>
            <div><label style={lbl}>Address</label><input style={inp} value={form.address || ''} onChange={f('address')} /></div>
          </Row2>
          <div style={{ marginTop: 10 }}>
            <label style={{ fontSize: 13, display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
              <input type="checkbox" checked={!!form.is_preferred} onChange={(e) => setForm((p: any) => ({ ...p, is_preferred: e.target.checked }))} />
              Preferred supplier
            </label>
          </div>
        </FormBox>
      )}
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead><tr><th style={th}>Name</th><th style={th}>GST</th><th style={th}>Contact</th><th style={th}>Phone</th><th style={th}>Preferred</th><th style={th}></th></tr></thead>
        <tbody>
          {rows.filter((r) => { const s = search.toLowerCase(); return !s || r.name?.toLowerCase().includes(s) || r.gst_number?.toLowerCase().includes(s) || r.contact_person?.toLowerCase().includes(s) || r.phone?.toLowerCase().includes(s); }).map((r) => (
            <tr key={r.id} style={{ opacity: r.is_active ? 1 : 0.5 }}>
              <td style={td}><span style={{ fontWeight: 600 }}>{r.name}{!r.is_active && <span style={{ marginLeft: 6, fontSize: 10, padding: '1px 6px', borderRadius: 8, background: '#f3f4f6', color: '#9ca3af', fontWeight: 600 }}>Disabled</span>}</span></td>
              <td style={{ ...td, color: '#6b7280' }}>{r.gst_number || '—'}</td>
              <td style={td}>{r.contact_person || '—'}</td>
              <td style={td}>{r.phone || '—'}</td>
              <td style={td}>{r.is_preferred ? <span style={{ color: '#16a34a', fontWeight: 600 }}>★ Yes</span> : '—'}</td>
              <td style={{ ...td, display: 'flex', gap: 6 }}>
                <button onClick={() => openEdit(r)} style={btnEdit}>Edit</button>
                <button onClick={() => toggleActive(r)}
                  style={{ padding: '4px 10px', fontSize: 11, borderRadius: 4, cursor: 'pointer', border: '1px solid', ...(r.is_active ? { background: '#fef9c3', color: '#92400e', borderColor: '#fde68a' } : { background: '#f0fdf4', color: '#16a34a', borderColor: '#bbf7d0' }) }}>
                  {r.is_active ? 'Disable' : 'Enable'}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ── MATERIALS ──────────────────────────────────────────────────────────────
const MATERIAL_TYPES = ['LOG', 'TIMBER', 'PLYWOOD', 'CONSUMABLE'];

// Unit options and locked units per type
const TYPE_UNITS: Record<string, string[]> = {
  LOG: ['CFT', 'CBM'],
  TIMBER: ['CFT', 'CBM'],
  PLYWOOD: ['SQFT'],
  CONSUMABLE: ['NOS'],
};

function MaterialsTab() {
  const [rows, setRows] = useState<any[]>([]);
  const [editing, setEditing] = useState<any | null>(null);
  const [form, setForm] = useState<any>({ heat_treated: false, unit: 'CFT', material_type: 'TIMBER' });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [search, setSearch] = useState('');
  const species = useSpecies();

  const load = useCallback(() => mastersApi.getMaterials().then(setRows), []);
  useEffect(() => { load(); }, [load]);

  const openAdd = () => { setForm({ heat_treated: false, unit: 'CFT', material_type: 'TIMBER' }); setEditing('new'); setFormError(''); };
  const openEdit = (r: any) => { setForm({ ...r }); setEditing(r.id); setFormError(''); };
  const close = () => { setEditing(null); setFormError(''); };

  const save = async () => {
    const t = (form.material_type || 'TIMBER').toUpperCase();
    if (['PLYWOOD', 'CONSUMABLE'].includes(t) && !(form.cost_per_unit > 0)) {
      setFormError('Cost per unit is required and must be greater than 0 for this material type.');
      return;
    }
    if (t === 'CONSUMABLE' && !(form.grade || '').trim()) {
      setFormError('Description is required for consumable materials.');
      return;
    }
    // For consumable, set name = description (grade field)
    const payload = { ...form };
    if (t === 'CONSUMABLE') {
      payload.name = (payload.grade || '').trim();
    }
    // Round cost to 2 decimals
    if (payload.cost_per_unit != null) {
      payload.cost_per_unit = Math.round(payload.cost_per_unit * 100) / 100;
    }
    setFormError('');
    setSaving(true);
    try {
      if (editing === 'new') await mastersApi.createMaterial(payload);
      else await mastersApi.updateMaterial(editing, payload);
      await load(); close();
    } catch (e: any) {
      setFormError(formatApiError(e, 'Save failed'));
    } finally { setSaving(false); }
  };

  const toggleActive = async (r: any) => {
    await mastersApi.toggleMaterialActive(r.id);
    load();
  };

  const f = (k: string) => (e: any) => setForm((p: any) => ({ ...p, [k]: e.target.value }));
  const fNum = (k: string) => (e: any) => setForm((p: any) => ({ ...p, [k]: e.target.value ? Number(e.target.value) : undefined }));

  const matType = (form.material_type || 'TIMBER').toUpperCase();
  const isLog = matType === 'LOG';
  const isTimber = matType === 'TIMBER';
  const isPlywood = matType === 'PLYWOOD';
  const isHardwareOrConsumable = matType === 'CONSUMABLE';
  const hasCost = isPlywood || isHardwareOrConsumable;
  const hasSpecies = isLog || isTimber;
  const unitOptions = TYPE_UNITS[matType] || ['CFT'];
  const lockedUnit = unitOptions.length === 1 ? unitOptions[0] : null;

  // Use wood_code from species for preview
  const selectedSpecies = species.find((s: any) => s.wood_code === form.species || s.common_name?.toLowerCase() === (form.species || '').toLowerCase());
  const woodCode = selectedSpecies?.wood_code || form.species || 'XX';
  const preview = materialCode(woodCode, form.length_mm, form.width_mm, form.thickness_mm, form.heat_treated);

  // CFT preview for LOG (cylinder formula: π × r² × L / 1,728,000)
  const logCft = isLog && form.circumference_mm && form.length_mm
    ? ((form.circumference_mm / (2 * Math.PI)) ** 2 * Math.PI * form.length_mm / 1_728_000).toFixed(4)
    : null;

  return (
    <div>
      <SectionHeader title="Materials" onAdd={openAdd} search={search} onSearch={setSearch} />
      {editing && (
        <FormBox title={editing === 'new' ? 'New Material' : 'Edit Material'} onSave={save} onCancel={close} saving={saving}>
          {/* Type selector first — drives all other fields */}
          <Row3>
            <div>
              <label style={lbl}>Type *</label>
              <select style={inp} value={form.material_type || 'TIMBER'} onChange={(e) => {
                const t = e.target.value.toUpperCase();
                const defaultUnit = TYPE_UNITS[t]?.[0] || 'CFT';
                const ht = t === 'PLYWOOD' ? true : false;
                setForm((p: any) => ({ ...p, material_type: t, unit: defaultUnit, heat_treated: ht }));
              }}>
                {MATERIAL_TYPES.map(t => <option key={t}>{t}</option>)}
              </select>
            </div>
            <div>
              <label style={lbl}>Unit</label>
              {lockedUnit
                ? <div style={{ ...inp, background: '#f3f4f6', color: '#6b7280', display: 'flex', alignItems: 'center' }}>{lockedUnit}</div>
                : <select style={inp} value={form.unit || unitOptions[0]} onChange={f('unit')}>
                    {unitOptions.map(u => <option key={u}>{u}</option>)}
                  </select>
              }
            </div>
            {hasSpecies && (
              <div>
                <label style={lbl}>Species *</label>
                <select style={inp} value={form.species || ''} onChange={f('species')}>
                  <option value="">Select…</option>
                  {species.map((s: any) => (
                    <option key={s.id} value={s.wood_code}>{s.wood_code} — {s.common_name}</option>
                  ))}
                </select>
              </div>
            )}
          </Row3>

          {/* LOG: circumference + length */}
          {isLog && (
            <>
              <div style={{ background: '#1e293b', color: '#86efac', fontFamily: 'monospace', fontSize: 13, padding: '6px 14px', borderRadius: 6, marginTop: 10, marginBottom: 6 }}>
                {logCft ? `Approx. ${logCft} CFT per log` : 'Enter circumference & length to preview CFT'}
              </div>
              <Row2>
                <div><label style={lbl}>Avg Circumference (mm)</label><input style={inp} type="number" value={form.circumference_mm || ''} onChange={fNum('circumference_mm')} placeholder="e.g. 1200" /></div>
                <div><label style={lbl}>Length (mm)</label><input style={inp} type="number" value={form.length_mm || ''} onChange={fNum('length_mm')} placeholder="e.g. 3000" /></div>
              </Row2>
              <div style={{ fontSize: 11, color: '#6b7280', marginTop: 4 }}>CFT calculated via cylinder formula: π × r² × L / 1,728,000. Cost tracked in Species master.</div>
            </>
          )}

          {/* TIMBER: L × W × T */}
          {isTimber && (
            <>
              <div style={{ background: '#1e293b', color: '#86efac', fontFamily: 'monospace', fontSize: 15, fontWeight: 700, padding: '8px 14px', borderRadius: 6, marginTop: 10, marginBottom: 6, letterSpacing: '0.08em' }}>
                {preview}
              </div>
              <Row3>
                <div><label style={lbl}>Length (mm)</label><input style={inp} type="number" value={form.length_mm || ''} onChange={fNum('length_mm')} placeholder="e.g. 1200" /></div>
                <div><label style={lbl}>Width (mm)</label><input style={inp} type="number" value={form.width_mm || ''} onChange={fNum('width_mm')} placeholder="e.g. 075" /></div>
                <div><label style={lbl}>Thickness (mm)</label><input style={inp} type="number" value={form.thickness_mm || ''} onChange={fNum('thickness_mm')} placeholder="e.g. 050" /></div>
              </Row3>
              <div style={{ fontSize: 11, color: '#6b7280', marginTop: 4 }}>Cost per CFT tracked in Species master.</div>
            </>
          )}

          {/* PLYWOOD: L × W (SQFT = L×W / 92,900) */}
          {isPlywood && (
            <>
              <Row3>
                <div><label style={lbl}>Length (mm)</label><input style={inp} type="number" value={form.length_mm || ''} onChange={fNum('length_mm')} placeholder="e.g. 2440" /></div>
                <div><label style={lbl}>Width (mm)</label><input style={inp} type="number" value={form.width_mm || ''} onChange={fNum('width_mm')} placeholder="e.g. 1220" /></div>
                <div><label style={lbl}>Thickness (mm)</label><input style={inp} type="number" value={form.thickness_mm || ''} onChange={fNum('thickness_mm')} placeholder="e.g. 12" /></div>
              </Row3>
              {form.length_mm && form.width_mm && (
                <div style={{ fontSize: 11, color: '#6b7280', marginTop: 4 }}>
                  = {((form.length_mm * form.width_mm) / 92_900).toFixed(4)} SQFT per sheet
                </div>
              )}
            </>
          )}

          {/* CONSUMABLE: just name/description */}
          {isHardwareOrConsumable && (
            <div style={{ fontSize: 11, color: '#6b7280', marginTop: 8 }}>Unit is always NOS (count). Enter description and cost per unit below.</div>
          )}

          {/* Common fields */}
          <Row2>
            <div><label style={lbl}>{isHardwareOrConsumable ? 'Description *' : 'Grade / Description'}</label><input style={{ ...inp, borderColor: isHardwareOrConsumable && !(form.grade || '').trim() ? '#fca5a5' : '#d1d5db' }} value={form.grade || ''} onChange={f('grade')} placeholder={isHardwareOrConsumable ? 'e.g. Nails 2 inch (used as Code/Name)' : 'A, B, Premium, or item description…'} /></div>
            {hasCost
              ? <div>
                  <label style={lbl}>Cost per Unit * (₹/{lockedUnit || form.unit})</label>
                  <input style={{ ...inp, borderColor: hasCost && !(form.cost_per_unit > 0) ? '#fca5a5' : '#d1d5db' }} type="number" min="0" step="0.01" value={form.cost_per_unit ?? ''} onChange={(e) => {
                    const val = e.target.value;
                    setForm((p: any) => ({ ...p, cost_per_unit: val === '' ? undefined : parseFloat(val) }));
                  }} placeholder="e.g. 0.25" />
                </div>
              : <div style={{ display: 'flex', alignItems: 'flex-end', paddingBottom: 4 }}><span style={{ fontSize: 11, color: '#9ca3af' }}>Cost tracked in Species master</span></div>
            }
          </Row2>
          {formError && <div style={{ color: '#dc2626', fontSize: 12, marginTop: 8, background: '#fef2f2', border: '1px solid #fca5a5', borderRadius: 6, padding: '6px 10px' }}>{formError}</div>}

          {hasSpecies && (
            <div style={{ marginTop: 10 }}>
              <label style={{ fontSize: 13, display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                <input type="checkbox" checked={!!form.heat_treated} onChange={(e) => setForm((p: any) => ({ ...p, heat_treated: e.target.checked }))} />
                Heat Treated (HT)
              </label>
            </div>
          )}

          <div style={{ marginTop: 10 }}>
            <label style={lbl}>Custom Name (optional — auto-generated if blank)</label>
            <input style={inp} value={form.name || ''} onChange={f('name')} placeholder="Leave blank to auto-generate" />
          </div>
        </FormBox>
      )}
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr>
            <th style={th}>Code / Name</th><th style={th}>Type</th><th style={th}>Species</th>
            <th style={th}>Dimensions</th><th style={th}>Unit</th><th style={th}>HT</th><th style={th}>Cost/Unit</th><th style={th}></th>
          </tr>
        </thead>
        <tbody>
          {rows.filter((r) => { const s = search.toLowerCase(); return !s || r.name?.toLowerCase().includes(s) || r.species?.toLowerCase().includes(s) || (r.material_type || '').toLowerCase().includes(s); }).map((r) => {
            const t = (r.material_type || '').toUpperCase();
            const dimStr = t === 'LOG'
              ? (r.circumference_mm ? `⌀ circ ${r.circumference_mm}mm × ${r.length_mm}mm` : '—')
              : [r.length_mm, r.width_mm, r.thickness_mm].filter(Boolean).join(' × ') + (r.length_mm ? ' mm' : '') || '—';
            const showCost = t === 'PLYWOOD' || t === 'CONSUMABLE';
            return (
              <tr key={r.id} style={{ opacity: r.is_active ? 1 : 0.5 }}>
                <td style={td}><span style={{ fontFamily: 'monospace', fontWeight: 700, color: '#1d4ed8' }}>{r.name}</span></td>
                <td style={{ ...td, color: '#6b7280' }}><span style={{ fontSize: 10, padding: '2px 6px', borderRadius: 8, background: t === 'LOG' ? '#fef3c7' : t === 'TIMBER' ? '#dcfce7' : t === 'PLYWOOD' ? '#dbeafe' : '#f3e8ff', color: '#374151', fontWeight: 600 }}>{t}</span></td>
                <td style={{ ...td, color: '#6b7280' }}>{r.species || '—'}</td>
                <td style={td}>{dimStr}</td>
                <td style={td}>{r.unit}</td>
                <td style={td}>{['LOG', 'TIMBER'].includes(t) ? (r.heat_treated ? <span style={{ color: '#16a34a', fontWeight: 600 }}>HT</span> : <span style={{ color: '#9ca3af' }}>NT</span>) : ''}</td>
                <td style={td}>{showCost && r.cost_per_unit ? `₹${r.cost_per_unit}` : <span style={{ color: '#d1d5db' }}>—</span>}</td>
                <td style={{ ...td, display: 'flex', gap: 6 }}>
                  <button onClick={() => openEdit(r)} style={btnEdit}>Edit</button>
                  <button onClick={() => toggleActive(r)}
                    style={{ padding: '4px 10px', fontSize: 11, borderRadius: 4, cursor: 'pointer', border: '1px solid', ...(r.is_active ? { background: '#fef9c3', color: '#92400e', borderColor: '#fde68a' } : { background: '#f0fdf4', color: '#16a34a', borderColor: '#bbf7d0' }) }}>
                    {r.is_active ? 'Disable' : 'Enable'}
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ── MACHINES ───────────────────────────────────────────────────────────────
const MACHINE_TYPES = ['BAND_SAW', 'CIRCULAR_SAW', 'PLANER', 'THICKNESSER', 'ROUTER', 'LATHE', 'DRILL_PRESS', 'SANDER', 'OTHER'];

function MachinesTab() {
  const [rows, setRows] = useState<any[]>([]);
  const [editing, setEditing] = useState<any | null>(null);
  const [form, setForm] = useState<any>({ capacity_hours_per_day: 9 });
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');

  const load = useCallback(() => mastersApi.getMachines().then(setRows), []);
  useEffect(() => { load(); }, [load]);

  const openAdd = () => { setForm({ capacity_hours_per_day: 9 }); setEditing('new'); };
  const openEdit = (r: any) => { setForm({ ...r }); setEditing(r.id); };
  const close = () => { setEditing(null); };

  const save = async () => {
    setSaving(true);
    try {
      if (editing === 'new') await mastersApi.createMachine(form);
      else await mastersApi.updateMachine(editing, form);
      await load(); close();
    } finally { setSaving(false); }
  };

  const toggleActive = async (r: any) => {
    await mastersApi.toggleMachineActive(r.id);
    load();
  };

  const f = (k: string) => (e: any) => setForm((p: any) => ({ ...p, [k]: e.target.value }));
  const fNum = (k: string) => (e: any) => setForm((p: any) => ({ ...p, [k]: Number(e.target.value) }));

  return (
    <div>
      <SectionHeader title="Machines" onAdd={openAdd} search={search} onSearch={setSearch} />
      {editing && (
        <FormBox title={editing === 'new' ? 'New Machine' : 'Edit Machine'} onSave={save} onCancel={close} saving={saving}>
          <Row2>
            <div><label style={lbl}>Machine Name *</label><input style={inp} value={form.name || ''} onChange={f('name')} placeholder="e.g. Band Saw #1" /></div>
            <div>
              <label style={lbl}>Machine Type *</label>
              <select style={inp} value={form.machine_type || ''} onChange={f('machine_type')}>
                <option value="">Select…</option>
                {MACHINE_TYPES.map(t => <option key={t}>{t}</option>)}
              </select>
            </div>
          </Row2>
          <Row2>
            <div><label style={lbl}>Capacity (hrs/day)</label><input style={inp} type="number" step="0.5" value={form.capacity_hours_per_day || 9} onChange={fNum('capacity_hours_per_day')} /></div>
            <div><label style={lbl}>Notes</label><input style={inp} value={form.notes || ''} onChange={f('notes')} /></div>
          </Row2>
        </FormBox>
      )}
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead><tr><th style={th}>Name</th><th style={th}>Type</th><th style={th}>Capacity (hrs/day)</th><th style={th}>Notes</th><th style={th}></th></tr></thead>
        <tbody>
          {rows.filter((r) => { const s = search.toLowerCase(); return !s || r.name?.toLowerCase().includes(s) || r.machine_type?.toLowerCase().includes(s); }).map((r) => (
            <tr key={r.id} style={{ opacity: r.is_active ? 1 : 0.5 }}>
              <td style={td}><span style={{ fontWeight: 600 }}>{r.name}{!r.is_active && <span style={{ marginLeft: 6, fontSize: 10, padding: '1px 6px', borderRadius: 8, background: '#f3f4f6', color: '#9ca3af', fontWeight: 600 }}>Disabled</span>}</span></td>
              <td style={{ ...td, color: '#6b7280' }}>{r.machine_type}</td>
              <td style={td}>{r.capacity_hours_per_day}h</td>
              <td style={{ ...td, color: '#9ca3af' }}>{r.notes || '—'}</td>
              <td style={{ ...td, display: 'flex', gap: 6 }}>
                <button onClick={() => openEdit(r)} style={btnEdit}>Edit</button>
                <button onClick={() => toggleActive(r)}
                  style={{ padding: '4px 10px', fontSize: 11, borderRadius: 4, cursor: 'pointer', border: '1px solid', ...(r.is_active ? { background: '#fef9c3', color: '#92400e', borderColor: '#fde68a' } : { background: '#f0fdf4', color: '#16a34a', borderColor: '#bbf7d0' }) }}>
                  {r.is_active ? 'Disable' : 'Enable'}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ── WORKER ROLES ───────────────────────────────────────────────────────────
function WorkerRolesTab() {
  const [rows, setRows] = useState<any[]>([]);
  const [editing, setEditing] = useState<any | null>(null);
  const [form, setForm] = useState<any>({ count: 1, hours_per_day: 9, cost_per_hour: 0 });
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');

  const load = useCallback(() => mastersApi.getWorkerRoles().then(setRows), []);
  useEffect(() => { load(); }, [load]);

  const openAdd = () => { setForm({ count: 1, hours_per_day: 9, cost_per_hour: 0 }); setEditing('new'); };
  const openEdit = (r: any) => { setForm({ ...r }); setEditing(r.id); };
  const close = () => { setEditing(null); };

  const save = async () => {
    setSaving(true);
    try {
      if (editing === 'new') await mastersApi.createWorkerRole(form);
      else await mastersApi.updateWorkerRole(editing, form);
      await load(); close();
    } finally { setSaving(false); }
  };

  const toggleActive = async (r: any) => {
    await mastersApi.toggleWorkerRoleActive(r.id);
    load();
  };

  const f = (k: string) => (e: any) => setForm((p: any) => ({ ...p, [k]: e.target.value }));
  const fNum = (k: string) => (e: any) => setForm((p: any) => ({ ...p, [k]: Number(e.target.value) }));

  return (
    <div>
      <SectionHeader title="Worker Roles" onAdd={openAdd} search={search} onSearch={setSearch} />
      {editing && (
        <FormBox title={editing === 'new' ? 'New Worker Role' : 'Edit Worker Role'} onSave={save} onCancel={close} saving={saving}>
          <Row2>
            <div><label style={lbl}>Role Name *</label><input style={inp} value={form.role_name || ''} onChange={f('role_name')} placeholder="e.g. Sawyer, Carpenter" /></div>
            <div><label style={lbl}>Worker Count</label><input style={inp} type="number" value={form.count || 1} onChange={fNum('count')} /></div>
          </Row2>
          <Row2>
            <div><label style={lbl}>Hours / Day</label><input style={inp} type="number" step="0.5" value={form.hours_per_day || 9} onChange={fNum('hours_per_day')} /></div>
            <div><label style={lbl}>Cost / Hour (₹)</label><input style={inp} type="number" value={form.cost_per_hour || 0} onChange={fNum('cost_per_hour')} /></div>
          </Row2>
        </FormBox>
      )}
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead><tr><th style={th}>Role</th><th style={th}>Count</th><th style={th}>Hrs/Day</th><th style={th}>Cost/Hr</th><th style={th}></th></tr></thead>
        <tbody>
          {rows.filter((r) => { const s = search.toLowerCase(); return !s || r.role_name?.toLowerCase().includes(s); }).map((r) => (
            <tr key={r.id} style={{ opacity: r.is_active ? 1 : 0.5 }}>
              <td style={td}><span style={{ fontWeight: 600 }}>{r.role_name}{!r.is_active && <span style={{ marginLeft: 6, fontSize: 10, padding: '1px 6px', borderRadius: 8, background: '#f3f4f6', color: '#9ca3af', fontWeight: 600 }}>Disabled</span>}</span></td>
              <td style={td}>{r.count}</td>
              <td style={td}>{r.hours_per_day}h</td>
              <td style={td}>{r.cost_per_hour ? `₹${r.cost_per_hour}/hr` : '—'}</td>
              <td style={{ ...td, display: 'flex', gap: 6 }}>
                <button onClick={() => openEdit(r)} style={btnEdit}>Edit</button>
                <button onClick={() => toggleActive(r)}
                  style={{ padding: '4px 10px', fontSize: 11, borderRadius: 4, cursor: 'pointer', border: '1px solid', ...(r.is_active ? { background: '#fef9c3', color: '#92400e', borderColor: '#fde68a' } : { background: '#f0fdf4', color: '#16a34a', borderColor: '#bbf7d0' }) }}>
                  {r.is_active ? 'Disable' : 'Enable'}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ── CUSTOMER MAPPINGS PANEL (inline, per product) ─────────────────────────
function CustomerMappingsPanel({ productId }: { productId: string }) {
  const [mappings, setMappings] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [prices, setPrices] = useState<Record<string, any>>({});
  const [addingCustomer, setAddingCustomer] = useState(false);
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [pricingModal, setPricingModal] = useState<any | null>(null);
  const [bomModal, setBomModal] = useState<any | null>(null);
  const [error, setError] = useState('');
  const inpSm: React.CSSProperties = { padding: '4px 7px', fontSize: 12, border: '1px solid #d1d5db', borderRadius: 4, boxSizing: 'border-box' as const };

  const loadMappings = useCallback(async () => {
    const ms = await pricingApi.getMappings({ product_id: productId });
    setMappings(ms);
    const priceMap: Record<string, any> = {};
    await Promise.all(ms.filter((m: any) => m.is_active).map(async (m: any) => {
      try { priceMap[m.id] = await pricingApi.calculate(m.id); } catch { /* no config yet */ }
    }));
    setPrices(priceMap);
  }, [productId]);

  useEffect(() => {
    loadMappings();
    mastersApi.getCustomers().then(setCustomers);
  }, [loadMappings]);

  const addMapping = async () => {
    if (!selectedCustomerId) return;
    setError('');
    try {
      await pricingApi.createMapping({ customer_id: selectedCustomerId, product_id: productId });
      setAddingCustomer(false); setSelectedCustomerId('');
      loadMappings();
    } catch (e: any) {
      setError(formatApiError(e, 'Failed to add customer'));
    }
  };

  const toggleMapping = async (id: string) => {
    await pricingApi.toggleMappingActive(id);
    loadMappings();
  };

  const assignedIds = new Set(mappings.map((m) => m.customer_id));
  const availableCustomers = customers.filter((c) => !assignedIds.has(c.id) && c.is_active);

  return (
    <div style={{ padding: '12px 20px 16px', background: '#fdf4ff', borderTop: '1px solid #e9d5ff' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: '#7c3aed', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Customers & Pricing</div>
        {!addingCustomer && (
          <button onClick={() => setAddingCustomer(true)} style={{ ...btnPrimary, padding: '3px 12px', fontSize: 11 }}>+ Add Customer</button>
        )}
      </div>

      {addingCustomer && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 10, background: '#fff', border: '1px solid #e9d5ff', borderRadius: 6, padding: '6px 10px' }}>
          <select style={{ ...inpSm, flex: 1 }} value={selectedCustomerId} onChange={(e) => setSelectedCustomerId(e.target.value)}>
            <option value="">Select customer…</option>
            {availableCustomers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <button onClick={addMapping} style={{ ...btnPrimary, padding: '3px 10px', fontSize: 11 }}>Add</button>
          <button onClick={() => { setAddingCustomer(false); setSelectedCustomerId(''); }} style={{ ...btnGhost, padding: '3px 8px', fontSize: 11 }}>Cancel</button>
        </div>
      )}
      {error && <div style={{ color: '#dc2626', fontSize: 11, marginBottom: 6 }}>{error}</div>}

      {mappings.length === 0 ? (
        <div style={{ fontSize: 12, color: '#9ca3af' }}>No customers assigned yet.</div>
      ) : (
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
          <thead>
            <tr>
              <th style={{ ...th, fontSize: 10 }}>Customer</th>
              <th style={{ ...th, fontSize: 10 }}>Status</th>
              <th style={{ ...th, fontSize: 10 }}>Std Cost</th>
              <th style={{ ...th, fontSize: 10 }}>Std Sale Price</th>
              <th style={{ ...th, fontSize: 10 }}>Del Cost</th>
              <th style={{ ...th, fontSize: 10 }}>Del Sale Price</th>
              <th style={{ ...th, fontSize: 10 }}></th>
            </tr>
          </thead>
          <tbody>
            {mappings.map((m) => {
              const p = prices[m.id];
              return (
                <tr key={m.id} style={{ opacity: m.is_active ? 1 : 0.5 }}>
                  <td style={{ ...td, fontSize: 12, fontWeight: 600, color: m.is_active ? '#7c3aed' : '#9ca3af' }}>{m.customer_name}</td>
                  <td style={{ ...td, fontSize: 12 }}>
                    <span style={{ fontSize: 10, padding: '2px 7px', borderRadius: 10, background: m.is_active ? '#dcfce7' : '#f3f4f6', color: m.is_active ? '#16a34a' : '#6b7280', fontWeight: 600 }}>
                      {m.is_active ? 'Active' : 'Disabled'}
                    </span>
                  </td>
                  <td style={{ ...td, fontSize: 11 }}>{p?.master?.subtotal != null ? `₹${p.master.subtotal.toFixed(2)}` : <span style={{ color: '#d1d5db' }}>—</span>}</td>
                  <td style={{ ...td, fontSize: 12, fontWeight: 700, color: '#15803d' }}>{p?.master?.final_price != null ? `₹${p.master.final_price.toFixed(2)}` : <span style={{ color: '#d1d5db', fontWeight: 400 }}>—</span>}</td>
                  <td style={{ ...td, fontSize: 11 }}>{p?.delivery?.subtotal != null ? `₹${p.delivery.subtotal.toFixed(2)}` : <span style={{ color: '#d1d5db' }}>—</span>}</td>
                  <td style={{ ...td, fontSize: 12, fontWeight: 700, color: '#15803d' }}>{p?.delivery?.final_price != null ? `₹${p.delivery.final_price.toFixed(2)}` : <span style={{ color: '#d1d5db', fontWeight: 400 }}>—</span>}</td>
                  <td style={{ ...td, display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                    <button onClick={() => setPricingModal(m)} style={{ ...btnEdit, fontSize: 10, padding: '3px 8px' }}>Pricing Config</button>
                    <button onClick={() => setBomModal(m)} style={{ ...btnEdit, fontSize: 10, padding: '3px 8px' }}>Delivery BOM</button>
                    <button onClick={() => toggleMapping(m.id)}
                      style={{ padding: '3px 8px', fontSize: 10, borderRadius: 4, cursor: 'pointer', border: '1px solid', ...(m.is_active ? { background: '#fef9c3', color: '#92400e', borderColor: '#fde68a' } : { background: '#f0fdf4', color: '#16a34a', borderColor: '#bbf7d0' }) }}>
                      {m.is_active ? 'Disable' : 'Enable'}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      {pricingModal && <PricingModal mapping={pricingModal} onClose={() => { setPricingModal(null); loadMappings(); }} />}
      {bomModal && <DeliveryBomModal mapping={bomModal} onClose={() => setBomModal(null)} />}
    </div>
  );
}

// ── INLINE BOM EDITOR PANEL ────────────────────────────────────────────────
function BomEditorPanel({ productId, onClose }: { productId: string; onClose: () => void }) {
  const [editingBomId, setEditingBomId] = useState<string | null>(null);
  const [bomForm, setBomForm] = useState<any>({ version: '1.0', items: [] });
  const [bomSaving, setBomSaving] = useState(false);
  const [bomError, setBomError] = useState('');
  const [consumables, setConsumables] = useState<any[]>([]);
  const [plywoodMats, setPlywoodMats] = useState<any[]>([]);
  const species = useSpecies();
  const inpSm: React.CSSProperties = { padding: '4px 6px', fontSize: 12, border: '1px solid #d1d5db', borderRadius: 4, boxSizing: 'border-box' as const, width: '100%' };

  useEffect(() => {
    mastersApi.getBomEligibleMaterials().then((mats: any[]) => {
      setConsumables(mats.filter((m: any) => m.material_type === 'CONSUMABLE'));
      setPlywoodMats(mats.filter((m: any) => m.material_type === 'PLYWOOD'));
    }).catch(() => {});
  }, []);

  useEffect(() => {
    mastersApi.getProductBom(productId).then((data) => {
      if (data.bom) {
        setEditingBomId(data.bom.id);
        const items = data.items.map((it: any) => {
          const mt = (it.material_type || '').toUpperCase();
          const isConsumable = mt === 'CONSUMABLE' || mt === 'PLYWOOD' || it.item_kind === 'consumable';
          return { ...it, item_kind: isConsumable ? 'consumable' : 'wood', heat_treated: it.heat_treated ?? false };
        });
        setBomForm({ version: data.bom.version, is_custom: data.bom.is_custom, notes: data.bom.notes || '', items });
      } else {
        setEditingBomId('new');
        setBomForm({ version: '1.0', is_custom: false, notes: '', items: [] });
      }
    }).catch(() => setBomError('Failed to load BOM'));
  }, [productId]);

  const calcCftUnit = (l?: number, w?: number, t?: number) => {
    if (l && w && t) return (l * w * t) / (304.8 * 304.8 * 304.8);
    return null;
  };

  const getWoodLineCost = (it: any) => {
    const sp = species.find((s: any) => s.id === it.species_id);
    if (!sp) return null;
    const cftUnit = calcCftUnit(it.req_length_mm, it.req_width_mm, it.req_thickness_mm);
    if (!cftUnit) return null;
    const rate = it.heat_treated ? sp.cost_per_unit_ht : sp.cost_per_unit_nt;
    if (!rate) return null;
    return cftUnit * (it.quantity || 1) * rate;
  };

  const getConsumableLineCost = (it: any) => {
    const mat = [...consumables, ...plywoodMats].find((m: any) => m.id === it.material_id);
    if (!mat || !mat.cost_per_unit) return 0;
    if (mat.material_type === 'PLYWOOD') {
      const l = it.req_length_mm || 0;
      const w = it.req_width_mm || 0;
      if (!l || !w) return 0;
      return ((l * w) / 92_900) * (it.quantity || 1) * mat.cost_per_unit;
    }
    return (it.quantity || 1) * mat.cost_per_unit;
  };

  const saveBom = async () => {
    setBomSaving(true); setBomError('');
    try {
      // For wood items, ensure timber material exists and get material_id
      const resolvedItems: any[] = [];
      for (const it of bomForm.items) {
        if (it.item_kind === 'wood') {
          if (!it.species_id) { setBomError('Please select a species for all wood items'); setBomSaving(false); return; }
          if (!it.req_length_mm || !it.req_width_mm || !it.req_thickness_mm) { setBomError('L, W, T are required for wood items'); setBomSaving(false); return; }
          const mat = await mastersApi.ensureTimberMaterial({
            species_id: it.species_id,
            length_mm: it.req_length_mm,
            width_mm: it.req_width_mm,
            thickness_mm: it.req_thickness_mm,
            heat_treated: it.heat_treated || false,
          });
          resolvedItems.push({
            material_id: mat.id,
            quantity: it.quantity || 1,
            unit: 'CFT',
            req_length_mm: it.req_length_mm,
            req_width_mm: it.req_width_mm,
            req_thickness_mm: it.req_thickness_mm,
            notes: it.notes || null,
          });
        } else {
          // consumable or plywood
          if (!it.material_id) { setBomError('Please select an item for all consumable/plywood items'); setBomSaving(false); return; }
          const mat = [...consumables, ...plywoodMats].find((m: any) => m.id === it.material_id);
          const isPlywood = mat?.material_type === 'PLYWOOD';
          resolvedItems.push({
            material_id: it.material_id,
            quantity: it.quantity || 1,
            unit: isPlywood ? 'SQFT' : 'NOS',
            req_length_mm: isPlywood ? (it.req_length_mm || null) : null,
            req_width_mm: isPlywood ? (it.req_width_mm || null) : null,
            notes: it.notes || null,
          });
        }
      }
      const payload = { ...bomForm, items: resolvedItems, product_id: productId, operations: [] };
      if (editingBomId === 'new') await mastersApi.createBom(payload);
      else await mastersApi.updateBom(editingBomId!, payload);
      onClose();
    } catch (e: any) {
      setBomError(formatApiError(e, 'BOM save failed'));
    } finally { setBomSaving(false); }
  };

  const defaultSpeciesId = species.find((s: any) => s.wood_code === 'PN' && s.is_active)?.id || '';

  const addWoodItem = () => setBomForm((p: any) => ({
    ...p, items: [...p.items, { item_kind: 'wood', species_id: defaultSpeciesId, quantity: 1, unit: 'CFT', req_length_mm: '', req_width_mm: '', req_thickness_mm: '', heat_treated: true }]
  }));
  const addConsumableItem = () => setBomForm((p: any) => ({
    ...p, items: [...p.items, { item_kind: 'consumable', material_id: '', quantity: 1, unit: 'NOS' }]
  }));
  const removeBomItem = (i: number) => setBomForm((p: any) => ({ ...p, items: p.items.filter((_: any, idx: number) => idx !== i) }));
  const updateBomItem = (i: number, k: string, v: any) => setBomForm((p: any) => ({ ...p, items: p.items.map((it: any, idx: number) => idx === i ? { ...it, [k]: v } : it) }));

  // Compute totals
  const woodTotal = bomForm.items.filter((it: any) => it.item_kind === 'wood').reduce((sum: number, it: any) => sum + (getWoodLineCost(it) || 0), 0);
  const consumableTotal = bomForm.items.filter((it: any) => it.item_kind === 'consumable').reduce((sum: number, it: any) => sum + (getConsumableLineCost(it) || 0), 0);
  const grandTotal = woodTotal + consumableTotal;

  // Tab-to-add: when user tabs out of the last ✕ button, auto-add a new row
  const handleWoodRowKeyDown = (e: React.KeyboardEvent, idx: number) => {
    if (e.key === 'Tab' && !e.shiftKey) {
      const isLastWood = idx === bomForm.items.length - 1 || bomForm.items.slice(idx + 1).every((it: any) => it.item_kind !== 'wood');
      if (isLastWood) { e.preventDefault(); addWoodItem(); }
    }
  };
  const handleConsumableRowKeyDown = (e: React.KeyboardEvent, idx: number) => {
    if (e.key === 'Tab' && !e.shiftKey) {
      const isLastConsumable = idx === bomForm.items.length - 1 || bomForm.items.slice(idx + 1).every((it: any) => it.item_kind !== 'consumable');
      if (isLastConsumable) { e.preventDefault(); addConsumableItem(); }
    }
  };

  return (
    <div style={{ padding: '14px 20px 16px', background: '#f8fafc', borderTop: '1px solid #e2e8f0' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: '#374151', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Bill of Materials</div>
        <button onClick={onClose} style={{ background: 'none', border: 'none', fontSize: 16, cursor: 'pointer', color: '#6b7280' }}>✕</button>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 8, marginBottom: 12 }}>
        <div><label style={{ ...lbl, marginTop: 0 }}>Version</label><input style={inp} value={bomForm.version} onChange={(e) => setBomForm((p: any) => ({ ...p, version: e.target.value }))} /></div>
        <div><label style={{ ...lbl, marginTop: 0 }}>Notes</label><input style={inp} value={bomForm.notes || ''} onChange={(e) => setBomForm((p: any) => ({ ...p, notes: e.target.value }))} /></div>
      </div>

      {/* Two-column layout: Wood left, Consumable right */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 10 }}>
        {/* LEFT: Wood items */}
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: '#92400e' }}>WOOD ITEMS</div>
            <button onClick={addWoodItem} style={{ ...btnGhost, fontSize: 10, padding: '2px 8px', background: '#fef3c7', color: '#92400e', borderColor: '#fde68a' }}>+ Add</button>
          </div>
          {bomForm.items.map((it: any, i: number) => {
            if (it.item_kind !== 'wood') return null;
            const cftUnit = calcCftUnit(it.req_length_mm, it.req_width_mm, it.req_thickness_mm);
            const cftTotal = cftUnit ? (cftUnit * (it.quantity || 1)).toFixed(4) : null;
            const lineCost = getWoodLineCost(it);
            return (
              <div key={i} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr 1fr 1fr 58px 58px auto', gap: 3, marginBottom: 5, alignItems: 'end' }}>
                <div>
                  {i === bomForm.items.findIndex((x: any) => x.item_kind === 'wood') && <label style={{ ...lbl, marginTop: 0, fontSize: 10 }}>Species</label>}
                  <select style={inpSm} value={it.species_id || ''} onChange={(e) => updateBomItem(i, 'species_id', e.target.value)}>
                    <option value="">…</option>
                    {species.filter((s: any) => s.is_active).map((s: any) => (
                      <option key={s.id} value={s.id}>{s.wood_code}</option>
                    ))}
                  </select>
                </div>
                <div>{i === bomForm.items.findIndex((x: any) => x.item_kind === 'wood') && <label style={{ ...lbl, marginTop: 0, fontSize: 10 }}>L</label>}<input style={inpSm} type="number" value={it.req_length_mm || ''} onChange={(e) => updateBomItem(i, 'req_length_mm', e.target.value ? parseFloat(e.target.value) : null)} /></div>
                <div>{i === bomForm.items.findIndex((x: any) => x.item_kind === 'wood') && <label style={{ ...lbl, marginTop: 0, fontSize: 10 }}>W</label>}<input style={inpSm} type="number" value={it.req_width_mm || ''} onChange={(e) => updateBomItem(i, 'req_width_mm', e.target.value ? parseFloat(e.target.value) : null)} /></div>
                <div>{i === bomForm.items.findIndex((x: any) => x.item_kind === 'wood') && <label style={{ ...lbl, marginTop: 0, fontSize: 10 }}>T</label>}<input style={inpSm} type="number" value={it.req_thickness_mm || ''} onChange={(e) => updateBomItem(i, 'req_thickness_mm', e.target.value ? parseFloat(e.target.value) : null)} /></div>
                <div>{i === bomForm.items.findIndex((x: any) => x.item_kind === 'wood') && <label style={{ ...lbl, marginTop: 0, fontSize: 10 }}>HT</label>}<select style={inpSm} value={it.heat_treated ? 'HT' : 'NT'} onChange={(e) => updateBomItem(i, 'heat_treated', e.target.value === 'HT')}><option value="HT">HT</option><option value="NT">NT</option></select></div>
                <div>{i === bomForm.items.findIndex((x: any) => x.item_kind === 'wood') && <label style={{ ...lbl, marginTop: 0, fontSize: 10 }}>Qty</label>}<input style={inpSm} type="number" min="1" step="1" value={it.quantity} onChange={(e) => updateBomItem(i, 'quantity', parseInt(e.target.value) || 1)} /></div>
                <div>{i === bomForm.items.findIndex((x: any) => x.item_kind === 'wood') && <label style={{ ...lbl, marginTop: 0, fontSize: 10 }}>CFT</label>}<span style={{ ...inpSm, display: 'block', background: '#f0fdf4', color: '#15803d', fontWeight: 600, textAlign: 'center', fontSize: 10 }}>{cftTotal || '—'}</span></div>
                <div>{i === bomForm.items.findIndex((x: any) => x.item_kind === 'wood') && <label style={{ ...lbl, marginTop: 0, fontSize: 10 }}>Cost</label>}<span style={{ ...inpSm, display: 'block', background: lineCost ? '#f0fdf4' : '#f9fafb', color: lineCost ? '#15803d' : '#9ca3af', fontWeight: 600, textAlign: 'right', fontSize: 10 }}>{lineCost != null ? `₹${lineCost.toFixed(2)}` : '—'}</span></div>
                <div style={{ paddingTop: i === bomForm.items.findIndex((x: any) => x.item_kind === 'wood') ? 16 : 0 }}><button onClick={() => removeBomItem(i)} onKeyDown={(e) => handleWoodRowKeyDown(e, i)} style={{ ...btnDanger, padding: '3px 6px', fontSize: 10 }}>✕</button></div>
              </div>
            );
          })}
          {woodTotal > 0 && <div style={{ textAlign: 'right', fontSize: 11, fontWeight: 700, color: '#92400e', marginTop: 4 }}>Wood: ₹{woodTotal.toFixed(2)}</div>}
        </div>

        {/* RIGHT: Consumable / Plywood items */}
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: '#1d4ed8' }}>CONSUMABLE / PLYWOOD</div>
            <button onClick={addConsumableItem} style={{ ...btnGhost, fontSize: 10, padding: '2px 8px', background: '#eff6ff', color: '#1d4ed8', borderColor: '#bfdbfe' }}>+ Add</button>
          </div>
          {bomForm.items.map((it: any, i: number) => {
            if (it.item_kind !== 'consumable') return null;
            const selectedMat = [...consumables, ...plywoodMats].find((m: any) => m.id === it.material_id);
            const isPlywood = selectedMat?.material_type === 'PLYWOOD';
            const sqft = isPlywood && it.req_length_mm && it.req_width_mm ? ((it.req_length_mm * it.req_width_mm) / 92_900 * (it.quantity || 1)) : null;
            const lineCost = getConsumableLineCost(it);
            const isFirst = i === bomForm.items.findIndex((x: any) => x.item_kind === 'consumable');
            return (
              <div key={i} style={{ display: 'grid', gridTemplateColumns: '3fr 1fr 1fr 1fr 1fr 58px auto', gap: 3, marginBottom: 5, alignItems: 'end' }}>
                <div>
                  {isFirst && <label style={{ ...lbl, marginTop: 0, fontSize: 10 }}>Item</label>}
                  <select style={inpSm} value={it.material_id || ''} onChange={(e) => updateBomItem(i, 'material_id', e.target.value)}>
                    <option value="">Select…</option>
                    {consumables.length > 0 && <optgroup label="Consumables">
                      {consumables.map((m: any) => <option key={m.id} value={m.id}>{m.name}{m.cost_per_unit ? ` (₹${m.cost_per_unit})` : ''}</option>)}
                    </optgroup>}
                    {plywoodMats.length > 0 && <optgroup label="Plywood">
                      {plywoodMats.map((m: any) => <option key={m.id} value={m.id}>{m.name}{m.cost_per_unit ? ` (₹${m.cost_per_unit}/sqft)` : ''}</option>)}
                    </optgroup>}
                  </select>
                </div>
                <div>{isFirst && <label style={{ ...lbl, marginTop: 0, fontSize: 10 }}>L (mm)</label>}{isPlywood ? <input style={inpSm} type="number" value={it.req_length_mm || ''} onChange={(e) => updateBomItem(i, 'req_length_mm', e.target.value ? parseFloat(e.target.value) : null)} /> : <span />}</div>
                <div>{isFirst && <label style={{ ...lbl, marginTop: 0, fontSize: 10 }}>W (mm)</label>}{isPlywood ? <input style={inpSm} type="number" value={it.req_width_mm || ''} onChange={(e) => updateBomItem(i, 'req_width_mm', e.target.value ? parseFloat(e.target.value) : null)} /> : <span />}</div>
                <div>{isFirst && <label style={{ ...lbl, marginTop: 0, fontSize: 10 }}>SQFT</label>}{isPlywood ? <span style={{ ...inpSm, display: 'block', background: '#f0fdf4', color: '#15803d', fontWeight: 600, textAlign: 'center', fontSize: 10 }}>{sqft != null ? sqft.toFixed(2) : '0.00'}</span> : <span />}</div>
                <div>{isFirst && <label style={{ ...lbl, marginTop: 0, fontSize: 10 }}>Qty</label>}<input style={inpSm} type="number" min="1" step="1" value={it.quantity} onChange={(e) => updateBomItem(i, 'quantity', parseInt(e.target.value) || 1)} /></div>
                <div>{isFirst && <label style={{ ...lbl, marginTop: 0, fontSize: 10 }}>Cost</label>}<span style={{ ...inpSm, display: 'block', background: lineCost ? '#f0fdf4' : '#f9fafb', color: lineCost ? '#15803d' : '#9ca3af', fontWeight: 600, textAlign: 'right', fontSize: 10 }}>{lineCost != null ? `₹${lineCost.toFixed(2)}` : '₹0.00'}</span></div>
                <div style={{ paddingTop: isFirst ? 16 : 0 }}><button onClick={() => removeBomItem(i)} onKeyDown={(e) => handleConsumableRowKeyDown(e, i)} style={{ ...btnDanger, padding: '3px 6px', fontSize: 10 }}>✕</button></div>
              </div>
            );
          })}
          {consumableTotal > 0 && <div style={{ textAlign: 'right', fontSize: 11, fontWeight: 700, color: '#1d4ed8', marginTop: 4 }}>Consumables: ₹{consumableTotal.toFixed(2)}</div>}
        </div>
      </div>

      {/* Grand total */}
      {grandTotal > 0 && (
        <div style={{ textAlign: 'right', fontSize: 13, fontWeight: 700, color: '#15803d', marginBottom: 8 }}>Total Material Cost: ₹{grandTotal.toFixed(2)}</div>
      )}

      {bomError && <div style={{ color: '#dc2626', fontSize: 12, marginBottom: 8 }}>{bomError}</div>}
      <div style={{ display: 'flex', gap: 8 }}>
        <button onClick={saveBom} disabled={bomSaving} style={{ ...btnPrimary, padding: '5px 14px', fontSize: 12 }}>{bomSaving ? 'Saving BOM…' : 'Save BOM'}</button>
        <button onClick={onClose} style={{ ...btnGhost, padding: '5px 12px', fontSize: 12 }}>Cancel</button>
      </div>
    </div>
  );
}

// ── PRODUCTS ───────────────────────────────────────────────────────────────
function ProductsTab() {
  const [rows, setRows] = useState<any[]>([]);
  const [editing, setEditing] = useState<any | null>(null);
  const [form, setForm] = useState<any>({});
  const [saving, setSaving] = useState(false);
  const [expandedBom, setExpandedBom] = useState<string | null>(null);
  const [expandedCustomer, setExpandedCustomer] = useState<string | null>(null);
  const [baseCosts, setBaseCosts] = useState<Record<string, number | null>>({});
  const [search, setSearch] = useState('');

  const load = useCallback(() => mastersApi.getProducts().then(setRows), []);
  useEffect(() => { load(); }, [load]);

  const loadBaseCosts = useCallback(async (products: any[]) => {
    const costs: Record<string, number | null> = {};
    await Promise.all(products.map(async (p) => {
      try { const r = await mastersApi.getProductBaseCost(p.id); costs[p.id] = r.material_cost ?? null; }
      catch { costs[p.id] = null; }
    }));
    setBaseCosts(costs);
  }, []);
  useEffect(() => { if (rows.length) loadBaseCosts(rows); }, [rows, loadBaseCosts]);

  const openAdd = () => { setForm({ unit: 'PCS' }); setEditing('new'); };
  const openEdit = (r: any) => { setForm({ ...r }); setEditing(r.id); };
  const close = () => { setEditing(null); };

  const save = async () => {
    setSaving(true);
    try {
      if (editing === 'new') await mastersApi.createProduct(form);
      else await mastersApi.updateProduct(editing, form);
      await load(); close();
    } finally { setSaving(false); }
  };

  const del = async (id: string) => {
    if (!window.confirm('Deactivate this product?')) return;
    await mastersApi.deleteProduct(id); load();
  };

  const toggleActive = async (r: any) => {
    await mastersApi.toggleProductActive(r.id);
    load();
  };

  const f = (k: string) => (e: any) => setForm((p: any) => ({ ...p, [k]: e.target.value }));

  return (
    <div>
      <SectionHeader title="Products" onAdd={openAdd} search={search} onSearch={setSearch} />
      {editing && (
        <FormBox title={editing === 'new' ? 'New Product' : 'Edit Product'} onSave={save} onCancel={close} saving={saving}>
          <Row2>
            <div><label style={lbl}>Product Name *</label><input style={inp} value={form.name || ''} onChange={f('name')} placeholder="e.g. Packing Case 12x8x6" /></div>
            <div><label style={lbl}>SKU / Code</label><input style={inp} value={form.sku || ''} onChange={f('sku')} placeholder="e.g. PC-12-08-06" /></div>
          </Row2>
          <Row3>
            <div>
              <label style={lbl}>Unit</label>
              <select style={inp} value={form.unit || 'PCS'} onChange={f('unit')}>
                {['PCS', 'SET', 'BOX', 'CFT', 'SQFT'].map(u => <option key={u}>{u}</option>)}
              </select>
            </div>
            <div><label style={lbl}>Category</label><input style={inp} value={form.category || ''} onChange={f('category')} placeholder="e.g. Packing, Furniture" /></div>
            <div><label style={lbl}>Product Type</label><input style={inp} value={form.product_type || ''} onChange={f('product_type')} placeholder="e.g. Box, Crate" /></div>
          </Row3>
          <div><label style={lbl}>Description</label><input style={inp} value={form.description || ''} onChange={f('description')} /></div>
        </FormBox>
      )}
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr>
            <th style={th}>Name</th><th style={th}>SKU</th><th style={th}>Category</th>
            <th style={th}>Unit</th><th style={th}>Material Cost (BOM)</th><th style={th}>BOM</th><th style={th}>Customers</th><th style={th}></th>
          </tr>
        </thead>
        <tbody>
          {rows.filter((r) => { const s = search.toLowerCase(); return !s || r.name?.toLowerCase().includes(s) || r.sku?.toLowerCase().includes(s) || r.category?.toLowerCase().includes(s); }).map((r) => {
            const matCost = baseCosts[r.id];
            return (
              <React.Fragment key={r.id}>
                <tr style={{ opacity: r.is_active ? 1 : 0.5 }}>
                  <td style={td}><span style={{ fontWeight: 600 }}>{r.name}{!r.is_active && <span style={{ marginLeft: 6, fontSize: 10, padding: '1px 6px', borderRadius: 8, background: '#f3f4f6', color: '#9ca3af', fontWeight: 600 }}>Disabled</span>}</span></td>
                  <td style={{ ...td, fontFamily: 'monospace', color: '#1d4ed8' }}>{r.sku || '—'}</td>
                  <td style={{ ...td, color: '#6b7280' }}>{r.category || '—'}</td>
                  <td style={td}>{r.unit}</td>
                  <td style={td}>
                    {matCost != null
                      ? <span style={{ fontWeight: 700, color: '#15803d' }}>₹{matCost.toFixed(2)}</span>
                      : <span style={{ color: '#d1d5db', fontSize: 11 }}>—</span>}
                  </td>
                  <td style={td}>
                    <button
                      onClick={() => { setExpandedCustomer(null); setExpandedBom(expandedBom === r.id ? null : r.id); }}
                      style={{ ...btnEdit, fontSize: 11, ...(expandedBom === r.id ? { background: '#fef3c7', color: '#92400e', borderColor: '#fde68a' } : {}) }}>
                      {expandedBom === r.id ? '▲ BOM' : '▼ Edit BOM'}
                    </button>
                  </td>
                  <td style={td}>
                    <button
                      onClick={() => { setExpandedBom(null); setExpandedCustomer(expandedCustomer === r.id ? null : r.id); }}
                      style={{ ...btnEdit, fontSize: 11, background: expandedCustomer === r.id ? '#e0f2fe' : '#f0fdf4', color: '#0369a1', borderColor: '#7dd3fc' }}>
                      {expandedCustomer === r.id ? '▲ Customers' : '▼ Customers'}
                    </button>
                  </td>
                  <td style={{ ...td, display: 'flex', gap: 6 }}>
                    <button onClick={() => openEdit(r)} style={btnEdit}>Edit</button>
                    <button onClick={() => toggleActive(r)}
                      style={{ padding: '4px 10px', fontSize: 11, borderRadius: 4, cursor: 'pointer', border: '1px solid', ...(r.is_active ? { background: '#fef9c3', color: '#92400e', borderColor: '#fde68a' } : { background: '#f0fdf4', color: '#16a34a', borderColor: '#bbf7d0' }) }}>
                      {r.is_active ? 'Disable' : 'Enable'}
                    </button>
                  </td>
                </tr>
                {expandedBom === r.id && (
                  <tr>
                    <td colSpan={8} style={{ padding: 0 }}>
                      <BomEditorPanel productId={r.id} onClose={() => { setExpandedBom(null); load(); }} />
                    </td>
                  </tr>
                )}
                {expandedCustomer === r.id && (
                  <tr>
                    <td colSpan={8} style={{ padding: 0 }}>
                      <CustomerMappingsPanel productId={r.id} />
                    </td>
                  </tr>
                )}
              </React.Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ── IMPORT ─────────────────────────────────────────────────────────────────
const IMPORT_TYPES = [
  { key: 'customers', label: 'Customers' },
  { key: 'suppliers', label: 'Suppliers' },
  { key: 'materials', label: 'Materials' },
  { key: 'products', label: 'Products' },
  { key: 'boms', label: 'BOMs' },
  { key: 'machines', label: 'Machines' },
  { key: 'worker_roles', label: 'Worker Roles' },
];

const IMPORT_NOTES: Record<string, string> = {
  customers: 'name is required',
  suppliers: 'name is required. is_preferred: yes/no',
  materials: 'name, unit, material_type required. material_type: LOG/TIMBER/PLYWOOD/CONSUMABLE. heat_treated: yes/no',
  products: 'name, product_type required. product_type: PALLET/CRATE/CUSTOM',
  boms: 'Uses 3 sheets: BOM, BOM_Items, BOM_Operations',
  machines: 'name, machine_type required',
  worker_roles: 'role_name is required',
};

function ImportTab() {
  const [type, setType] = useState('customers');
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const downloadTemplate = () => {
    importsApi.downloadTemplate(type).catch((e: any) => setError(formatApiError(e, 'Template download failed')));
  };

  const submit = async () => {
    if (!file) { setError('Select a file first'); return; }
    setLoading(true); setError(''); setResult(null);
    try {
      const res = await importsApi.importExcel(type, file);
      setResult(res);
    } catch (e: any) {
      setError(formatApiError(e, 'Import failed'));
    } finally { setLoading(false); }
  };

  return (
    <div>
      <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 14 }}>Excel Import</div>
      <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: 20, maxWidth: 480 }}>
        <div>
          <label style={lbl}>Import Type</label>
          <select style={inp} value={type} onChange={(e) => { setType(e.target.value); setResult(null); setError(''); }}>
            {IMPORT_TYPES.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
          </select>
        </div>
        <div style={{ marginTop: 10, display: 'flex', alignItems: 'center', gap: 10 }}>
          <button onClick={downloadTemplate} style={{ ...btnGhost, padding: '5px 12px', fontSize: 12 }}>📥 Download Template</button>
          <span style={{ fontSize: 11, color: '#6b7280' }}>{IMPORT_NOTES[type] || ''}</span>
        </div>
        <div style={{ marginTop: 12 }}>
          <label style={lbl}>Excel File (.xlsx)</label>
          <input
            type="file"
            accept=".xlsx,.xls"
            onChange={(e) => setFile(e.target.files?.[0] || null)}
            style={{ ...inp, padding: '5px 8px' }}
          />
        </div>
        {error && <div style={{ color: '#dc2626', fontSize: 12, marginTop: 8 }}>{error}</div>}
        <div style={{ marginTop: 14 }}>
          <button onClick={submit} disabled={loading || !file} style={btnPrimary}>
            {loading ? 'Importing…' : 'Import'}
          </button>
        </div>
        {result && (
          <div style={{ marginTop: 14, background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 6, padding: 12, fontSize: 12 }}>
            <div style={{ fontWeight: 600, color: '#16a34a', marginBottom: 4 }}>Import complete</div>
            <pre style={{ margin: 0, whiteSpace: 'pre-wrap', color: '#374151' }}>{JSON.stringify(result, null, 2)}</pre>
          </div>
        )}
      </div>
    </div>
  );
}

// ── MAIN PAGE ──────────────────────────────────────────────────────────────
const TABS = [
  { key: 'species', label: 'Species' },
  { key: 'customers', label: 'Customers' },
  { key: 'suppliers', label: 'Suppliers' },
  { key: 'materials', label: 'Materials' },
  { key: 'machines', label: 'Machines' },
  { key: 'worker_roles', label: 'Worker Roles' },
  { key: 'products', label: 'Products' },
  { key: 'import', label: 'Import' },
];

// Note: BOMs tab removed — BOMs are managed inline within the Products tab

export function MasterDataPage() {
  const [tab, setTab] = useState('species');
  const [speciesVersion, setSpeciesVersion] = useState(0);

  return (
    <div style={{ padding: 24 }}>
      <h1 style={{ margin: '0 0 20px', fontSize: 22, fontWeight: 700 }}>Master Data</h1>

      {/* Tab bar */}
      <div style={{ display: 'flex', gap: 4, borderBottom: '2px solid #e5e7eb', marginBottom: 24, flexWrap: 'wrap' }}>
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            style={{
              padding: '8px 16px', fontSize: 13, border: 'none', cursor: 'pointer', borderRadius: '6px 6px 0 0',
              background: tab === t.key ? '#fff' : 'transparent',
              color: tab === t.key ? '#1d4ed8' : '#6b7280',
              fontWeight: tab === t.key ? 700 : 400,
              borderBottom: tab === t.key ? '2px solid #1d4ed8' : '2px solid transparent',
              marginBottom: -2,
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Tab content */}
      <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 10, padding: 20 }}>
        {tab === 'species' && <SpeciesTab onSaved={() => setSpeciesVersion((v) => v + 1)} />}
        {tab === 'customers' && <CustomersTab speciesVersion={speciesVersion} />}
        {tab === 'suppliers' && <SuppliersTab />}
        {tab === 'materials' && <MaterialsTab />}
        {tab === 'machines' && <MachinesTab />}
        {tab === 'worker_roles' && <WorkerRolesTab />}
        {tab === 'products' && <ProductsTab />}
        {tab === 'import' && <ImportTab />}
      </div>
    </div>
  );
}
