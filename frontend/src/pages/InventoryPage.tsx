import React, { useEffect, useState, useCallback } from 'react';
import { inventoryApi, productionApi, procurementApi, speciesApi } from '../api/client';
import { useWebSocketEvent } from '../hooks/useWebSocket';
import { fromMm, detectUnitMode, toMm } from '../utils/orderGrid';

interface InventoryRow {
  id: string;
  material_id: string | null;
  material_name: string;
  species: string | null;
  material_type: string | null;
  length_mm: number | null;
  width_mm: number | null;
  thickness_mm: number | null;
  unit: string;
  quantity_available: number;
  quantity_reserved: number;
  quantity_in_seasoning: number;
  quantity_projected: number;
  quantity_free: number;
  bom_classification: string | null;
  bom_piece_key: string | null;
  location: string | null;
}

interface Shortfall {
  material_name: string;
  shortfall_qty: number;
  unit: string;
}

// ── Add Stock Modal ────────────────────────────────────────────────────────

function AddStockModal({
  onClose,
  onSaved,
}: {
  onClose: () => void;
  onSaved: () => void;
}) {
  const [speciesList, setSpeciesList] = useState<any[]>([]);
  const [woodCode, setWoodCode] = useState('');
  const [lengthMm, setLengthMm] = useState('');
  const [widthMm, setWidthMm] = useState('');
  const [thicknessMm, setThicknessMm] = useState('');
  const [htNt, setHtNt] = useState('NT');
  const [qty, setQty] = useState('');
  const [location, setLocation] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { speciesApi.getSpecies().then(setSpeciesList).catch(() => {}); }, []);

  // Live material code preview (auto-convert to MM)
  const matCode = woodCode && lengthMm && widthMm && thicknessMm
    ? (() => {
        const lv = parseFloat(lengthMm);
        const mode = detectUnitMode(lv);
        const l = Math.round(toMm(lv, 'length', mode));
        const w = Math.round(toMm(parseFloat(widthMm), 'width', mode));
        const t = Math.round(toMm(parseFloat(thicknessMm), 'thickness', mode));
        return `${woodCode}-${String(l).padStart(4, '0')}-${String(w).padStart(3, '0')}-${String(t).padStart(3, '0')}-${htNt}`;
      })()
    : null;

  const submit = async () => {
    if (!woodCode || !lengthMm || !widthMm || !thicknessMm || !qty || parseFloat(qty) <= 0) {
      setError('Fill in all fields with valid values.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const lv = parseFloat(lengthMm);
      const mode = detectUnitMode(lv);
      await inventoryApi.adjustInventory({
        wood_code: woodCode,
        length_mm: toMm(lv, 'length', mode),
        width_mm: toMm(parseFloat(widthMm), 'width', mode),
        thickness_mm: toMm(parseFloat(thicknessMm), 'thickness', mode),
        ht_nt: htNt,
        quantity_to_add: parseFloat(qty),
        location: location || undefined,
      });
      onSaved();
      onClose();
    } catch (e: any) {
      setError(e?.response?.data?.detail || 'Failed to add stock');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
      <div style={{ background: '#fff', borderRadius: 10, padding: 28, width: 480, boxShadow: '0 8px 32px rgba(0,0,0,0.18)' }}>
        <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 20 }}>Add Stock</div>

        {/* Material code preview */}
        {matCode && (
          <div style={{ background: '#1e293b', color: '#86efac', fontFamily: 'monospace', fontSize: 14, fontWeight: 700, padding: '8px 14px', borderRadius: 6, marginBottom: 16, letterSpacing: '0.08em' }}>
            {matCode}
          </div>
        )}

        <label style={labelStyle}>Species (Wood Code) *</label>
        <select value={woodCode} onChange={(e) => setWoodCode(e.target.value)} style={inputStyle}>
          <option value="">— select species —</option>
          {speciesList.map((s) => (
            <option key={s.id} value={s.wood_code}>{s.wood_code} — {s.common_name}</option>
          ))}
        </select>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
          <div>
            <label style={labelStyle}>Length * <span style={{ color: '#9ca3af', fontWeight: 400 }}>(mm or ft)</span></label>
            <input type="number" value={lengthMm} onChange={(e) => setLengthMm(e.target.value)} placeholder="e.g. 1200 or 4" style={inputStyle} />
            {lengthMm && (() => {
              const v = parseFloat(lengthMm);
              const mode = detectUnitMode(v);
              const mm = toMm(v, 'length', mode);
              return <div style={{ fontSize: 11, color: '#9ca3af', marginTop: 2 }}>{mode === 'FT_IN' ? `${v} ft = ${mm.toFixed(0)} mm` : `${v} mm = ${(v / 304.8).toFixed(2)} ft`}</div>;
            })()}
          </div>
          <div>
            <label style={labelStyle}>Width * <span style={{ color: '#9ca3af', fontWeight: 400 }}>(mm or in)</span></label>
            <input type="number" value={widthMm} onChange={(e) => setWidthMm(e.target.value)} placeholder="e.g. 75 or 3" style={inputStyle} />
            {widthMm && lengthMm && (() => {
              const lv = parseFloat(lengthMm);
              const mode = detectUnitMode(lv);
              const v = parseFloat(widthMm);
              const mm = toMm(v, 'width', mode);
              return <div style={{ fontSize: 11, color: '#9ca3af', marginTop: 2 }}>{mode === 'FT_IN' ? `${v} in = ${mm.toFixed(1)} mm` : `${v} mm = ${(v / 25.4).toFixed(2)} in`}</div>;
            })()}
          </div>
          <div>
            <label style={labelStyle}>Thickness * <span style={{ color: '#9ca3af', fontWeight: 400 }}>(mm or in)</span></label>
            <input type="number" value={thicknessMm} onChange={(e) => setThicknessMm(e.target.value)} placeholder="e.g. 50 or 2" style={inputStyle} />
            {thicknessMm && lengthMm && (() => {
              const lv = parseFloat(lengthMm);
              const mode = detectUnitMode(lv);
              const v = parseFloat(thicknessMm);
              const mm = toMm(v, 'thickness', mode);
              return <div style={{ fontSize: 11, color: '#9ca3af', marginTop: 2 }}>{mode === 'FT_IN' ? `${v} in = ${mm.toFixed(1)} mm` : `${v} mm = ${(v / 25.4).toFixed(2)} in`}</div>;
            })()}
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <div>
            <label style={labelStyle}>HT / NT *</label>
            <select value={htNt} onChange={(e) => setHtNt(e.target.value)} style={inputStyle}>
              <option value="NT">NT — Non Heat Treated</option>
              <option value="HT">HT — Heat Treated</option>
            </select>
          </div>
          <div>
            <label style={labelStyle}>Quantity (CFT) *</label>
            <input type="number" min="0" step="0.1" value={qty} onChange={(e) => setQty(e.target.value)} placeholder="e.g. 50" style={inputStyle} />
          </div>
        </div>

        <label style={labelStyle}>Location (optional)</label>
        <input type="text" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="e.g. Yard A, Shed 2" style={inputStyle} />

        {error && <div style={{ color: '#dc2626', fontSize: 12, marginBottom: 12 }}>{error}</div>}

        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 16 }}>
          <button onClick={onClose} style={cancelBtnStyle}>Cancel</button>
          <button onClick={submit} disabled={saving} style={primaryBtnStyle}>
            {saving ? 'Saving...' : 'Add Stock'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Main Page ──────────────────────────────────────────────────────────────

export function InventoryPage() {
  const [inventory, setInventory] = useState<InventoryRow[]>([]);
  const [shortfalls, setShortfalls] = useState<Shortfall[]>([]);
  const [planResult, setPlanResult] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [showAddStock, setShowAddStock] = useState(false);
  const [lastAction, setLastAction] = useState('');
  const [search, setSearch] = useState('');
  const [showShortfallOnly, setShowShortfallOnly] = useState(false);
  const [locationFilter, setLocationFilter] = useState('');
  const [bomFilter, setBomFilter] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [inv, sf] = await Promise.all([
        inventoryApi.getInventory(),
        procurementApi.getShortfalls().catch(() => null),
      ]);
      setInventory(inv);
      setShortfalls(sf?.shortfalls || []);
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshPlan = useCallback(async () => {
    try {
      const plan = await productionApi.getPlan();
      setPlanResult(plan);
    } catch {
      setPlanResult(null);
    }
  }, []);

  useEffect(() => {
    load();
    refreshPlan();
  }, [load, refreshPlan]);

  useWebSocketEvent('plan_refresh', () => {
    load();
    refreshPlan();
  });

  const handleStockAdded = () => {
    setLastAction('Stock added — plan recalculated');
    load();
    refreshPlan();
  };

  return (
    <div style={{ padding: 24 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700 }}>Inventory</h1>
          {lastAction && <div style={{ fontSize: 12, color: '#16a34a', marginTop: 2 }}>↻ {lastAction}</div>}
        </div>
        <button onClick={() => setShowAddStock(true)} style={primaryBtnStyle}>
          + Add Stock
        </button>
      </div>

      {/* Search / filter bar */}
      {(() => {
        const locations = Array.from(new Set(inventory.map((r) => r.location).filter(Boolean))) as string[];
        return (
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 16, flexWrap: 'wrap' }}>
            <input
              type="text"
              placeholder="Search material or species..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ padding: '7px 12px', fontSize: 13, border: '1px solid #d1d5db', borderRadius: 6, width: 260 }}
            />
            {locations.length > 0 && (
              <select
                value={locationFilter}
                onChange={(e) => setLocationFilter(e.target.value)}
                style={{ padding: '7px 10px', fontSize: 13, border: '1px solid #d1d5db', borderRadius: 6 }}
              >
                <option value="">All Locations</option>
                {locations.map((loc) => <option key={loc} value={loc}>{loc}</option>)}
              </select>
            )}
            <select
              value={bomFilter}
              onChange={(e) => setBomFilter(e.target.value)}
              style={{ padding: '7px 10px', fontSize: 13, border: '1px solid #d1d5db', borderRadius: 6 }}
            >
              <option value="">All Types</option>
              <option value="BOM_SIZE">🟢 BOM Size</option>
              <option value="MATERIAL">🔵 Raw</option>
              <option value="SCRAP">🔴 Scrap</option>
              <option value="NONE">— Unclassified</option>
            </select>
            <button
              onClick={() => setShowShortfallOnly((v) => !v)}
              style={{
                padding: '6px 14px', fontSize: 12, borderRadius: 6, cursor: 'pointer', border: '1px solid',
                borderColor: showShortfallOnly ? '#dc2626' : '#d1d5db',
                background: showShortfallOnly ? '#fef2f2' : '#f9fafb',
                color: showShortfallOnly ? '#dc2626' : '#6b7280',
                fontWeight: showShortfallOnly ? 700 : 400,
              }}
            >
              ⚠ Shortfall only
            </button>
            {(search || locationFilter || bomFilter || showShortfallOnly) && (
              <button onClick={() => { setSearch(''); setLocationFilter(''); setBomFilter(''); setShowShortfallOnly(false); }} style={{ fontSize: 12, color: '#6b7280', background: 'none', border: 'none', cursor: 'pointer', textDecoration: 'underline' }}>
                Clear filters
              </button>
            )}
          </div>
        );
      })()}

      {/* Shortfalls banner */}
      {shortfalls.length > 0 && (
        <div style={{ background: '#fef2f2', border: '1px solid #fca5a5', borderRadius: 8, padding: '10px 16px', marginBottom: 20, fontSize: 13 }}>
          <span style={{ fontWeight: 600, color: '#dc2626' }}>⚠ Material shortfalls for active orders: </span>
          {shortfalls.map((s) => (
            <span key={s.material_name} style={{ marginLeft: 8, background: '#fee2e2', padding: '2px 8px', borderRadius: 6, fontSize: 12 }}>
              {s.material_name}: {s.shortfall_qty?.toFixed(2)} {s.unit} needed
            </span>
          ))}
        </div>
      )}

      {/* Inventory table */}
      <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 10, overflow: 'hidden', marginBottom: 24 }}>
        <table style={{ width: '100%', fontSize: 13, borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ background: '#f9fafb', borderBottom: '1px solid #e5e7eb' }}>
              <th style={thStyle}>Material</th>
              <th style={{ ...thStyle, textAlign: 'right' }}>Available</th>
              <th style={{ ...thStyle, textAlign: 'right' }}>Projected</th>
              <th style={{ ...thStyle, textAlign: 'right' }}>Total</th>
              <th style={{ ...thStyle, textAlign: 'right' }}>Reserved</th>
              <th style={{ ...thStyle, textAlign: 'right' }}>Seasoning</th>
              <th style={{ ...thStyle, textAlign: 'right' }}>Free</th>
              <th style={thStyle}>Unit</th>
              <th style={thStyle}>Type</th>
              <th style={thStyle}>Location</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={10} style={{ textAlign: 'center', padding: 32, color: '#9ca3af' }}>Loading...</td></tr>
            ) : inventory.length === 0 ? (
              <tr><td colSpan={10} style={{ textAlign: 'center', padding: 32, color: '#9ca3af' }}>No inventory records</td></tr>
            ) : (() => {
              const filtered = inventory
                .filter((row) => {
                  const q = search.toLowerCase();
                  const matchSearch = !q || row.material_name?.toLowerCase().includes(q) || (row.species || '').toLowerCase().includes(q);
                  const matchLocation = !locationFilter || row.location === locationFilter;
                  const matchShortfall = !showShortfallOnly || shortfalls.some((s) => s.material_name === row.material_name);
                  const matchBom = !bomFilter || (bomFilter === 'NONE' ? !row.bom_classification : row.bom_classification === bomFilter);
                  return matchSearch && matchLocation && matchShortfall && matchBom;
                });

              if (filtered.length === 0) {
                return <tr><td colSpan={10} style={{ textAlign: 'center', padding: 32, color: '#9ca3af' }}>No matching records</td></tr>;
              }

              // Sort: BOM_SIZE first (grouped by bom_piece_key), then Raw, then unclassified
              const sortOrder: Record<string, number> = { BOM_SIZE: 0, MATERIAL: 1, SCRAP: 2 };
              const sorted = [...filtered].sort((a, b) => {
                const ca = sortOrder[a.bom_classification || ''] ?? 3;
                const cb = sortOrder[b.bom_classification || ''] ?? 3;
                if (ca !== cb) return ca - cb;
                if (a.bom_piece_key && b.bom_piece_key) return a.bom_piece_key.localeCompare(b.bom_piece_key);
                return a.material_name.localeCompare(b.material_name);
              });

              // Track group headers for BOM_SIZE items
              let lastGroup = '';
              const elements: React.ReactNode[] = [];

              sorted.forEach((row) => {
                // Group header for BOM_SIZE items
                if (row.bom_classification === 'BOM_SIZE' && row.bom_piece_key && row.bom_piece_key !== lastGroup) {
                  lastGroup = row.bom_piece_key;
                  const groupRows = sorted.filter((r) => r.bom_piece_key === row.bom_piece_key);
                  const groupAvail = groupRows.reduce((s, r) => s + r.quantity_available, 0);
                  const groupFree = groupRows.reduce((s, r) => s + r.quantity_free, 0);
                  elements.push(
                    <tr key={`grp-${row.bom_piece_key}`} style={{ background: '#f0fdf4', borderTop: '2px solid #bbf7d0' }}>
                      <td colSpan={6} style={{ ...tdStyle, fontWeight: 700, fontSize: 12, color: '#15803d' }}>
                        🟢 BOM Size: {row.bom_piece_key}
                        <span style={{ fontWeight: 400, color: '#6b7280', marginLeft: 8 }}>{groupRows.length} item{groupRows.length !== 1 ? 's' : ''}</span>
                      </td>
                      <td style={{ ...tdStyle, textAlign: 'right', fontWeight: 700, color: '#15803d' }}>{groupFree.toFixed(1)}</td>
                      <td colSpan={3} style={{ ...tdStyle, textAlign: 'right', fontSize: 11, color: '#6b7280' }}>
                        Total avail: {groupAvail.toFixed(1)} CFT
                      </td>
                    </tr>
                  );
                } else if (row.bom_classification !== 'BOM_SIZE' && lastGroup) {
                  lastGroup = '';
                }

                const isShortfall = shortfalls.some((s) => s.material_name === row.material_name);
                elements.push(
                  <tr key={row.id} style={{ borderTop: '1px solid #f3f4f6', background: isShortfall ? '#fff7f7' : row.bom_classification === 'BOM_SIZE' ? '#fafff9' : undefined }}>
                    <td style={tdStyle}>
                      <span style={{ fontWeight: 600 }}>{row.material_name}</span>
                      {row.species && <span style={{ color: '#9ca3af', marginLeft: 6, fontSize: 11 }}>{row.species}</span>}
                      {isShortfall && <span style={{ marginLeft: 6, fontSize: 10, color: '#dc2626' }}>⚠ shortfall</span>}
                    </td>
                    <td style={{ ...tdStyle, textAlign: 'right' }}>{row.quantity_available?.toFixed(1)}</td>
                    <td style={{ ...tdStyle, textAlign: 'right', color: (row.quantity_projected || 0) > 0 ? '#7c3aed' : '#9ca3af' }}>{(row.quantity_projected || 0).toFixed(1)}</td>
                    <td style={{ ...tdStyle, textAlign: 'right', fontWeight: 600 }}>
                      {row.quantity_available?.toFixed(1)}
                      {(row.quantity_projected || 0) > 0 && <span style={{ color: '#7c3aed', fontSize: 11 }}> +{(row.quantity_projected || 0).toFixed(1)}</span>}
                    </td>
                    <td style={{ ...tdStyle, textAlign: 'right', color: '#6b7280' }}>{row.quantity_reserved?.toFixed(1)}</td>
                    <td style={{ ...tdStyle, textAlign: 'right', color: '#d97706' }}>{row.quantity_in_seasoning?.toFixed(1)}</td>
                    <td style={{ ...tdStyle, textAlign: 'right', fontWeight: 700, color: row.quantity_free < 10 ? '#dc2626' : '#16a34a' }}>
                      {row.quantity_free?.toFixed(1)}
                    </td>
                    <td style={{ ...tdStyle, color: '#6b7280' }}>{row.unit}</td>
                    <td style={tdStyle}>
                      {row.bom_classification === 'BOM_SIZE' ? (
                        <span style={{ fontSize: 10, padding: '2px 7px', borderRadius: 10, background: '#dcfce7', color: '#15803d', fontWeight: 600 }}>🟢 BOM Size</span>
                      ) : row.bom_classification === 'MATERIAL' ? (
                        <span style={{ fontSize: 10, padding: '2px 7px', borderRadius: 10, background: '#dbeafe', color: '#1d4ed8', fontWeight: 600 }}>🔵 Raw</span>
                      ) : row.bom_classification === 'SCRAP' ? (
                        <span style={{ fontSize: 10, padding: '2px 7px', borderRadius: 10, background: '#fee2e2', color: '#dc2626', fontWeight: 600 }}>🔴 Scrap</span>
                      ) : (
                        <span style={{ fontSize: 10, color: '#d1d5db' }}>—</span>
                      )}
                    </td>
                    <td style={{ ...tdStyle, color: '#9ca3af', fontSize: 11 }}>{row.location || '—'}</td>
                  </tr>
                );
              });

              return elements;
            })()
            }
          </tbody>
        </table>
      </div>

      {/* Plan impact summary */}
      {planResult && (
        <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 10, padding: 16 }}>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 12 }}>
            Current Production Plan Impact
            <span style={{ fontSize: 11, color: '#9ca3af', marginLeft: 8, fontWeight: 400 }}>as of {planResult.as_of}</span>
          </div>
          {planResult.orders.length === 0 ? (
            <p style={{ color: '#9ca3af', fontSize: 13 }}>No active orders scheduled.</p>
          ) : (
            <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ color: '#6b7280', borderBottom: '1px solid #e5e7eb' }}>
                  <th style={{ textAlign: 'left', padding: '4px 8px' }}>Order</th>
                  <th style={{ textAlign: 'left', padding: '4px 8px' }}>Customer</th>
                  <th style={{ textAlign: 'left', padding: '4px 8px' }}>Projected Delivery</th>
                  <th style={{ textAlign: 'left', padding: '4px 8px' }}>Feasible</th>
                  <th style={{ textAlign: 'left', padding: '4px 8px' }}>Shortfalls</th>
                </tr>
              </thead>
              <tbody>
                {planResult.orders.map((o: any) => (
                  <tr key={o.order_id} style={{ borderTop: '1px solid #f3f4f6' }}>
                    <td style={{ padding: '6px 8px', fontWeight: 600 }}>{o.order_number}</td>
                    <td style={{ padding: '6px 8px', color: '#374151' }}>{o.customer}</td>
                    <td style={{ padding: '6px 8px', color: o.on_time ? '#16a34a' : '#dc2626', fontWeight: 600 }}>
                      {o.projected_delivery_date}
                      {!o.on_time && <span style={{ marginLeft: 4, fontSize: 10 }}>⚠ late</span>}
                    </td>
                    <td style={{ padding: '6px 8px' }}>
                      <span style={{ color: o.feasible ? '#16a34a' : '#dc2626', fontWeight: 600 }}>
                        {o.feasible ? '✓ Yes' : '✗ No'}
                      </span>
                    </td>
                    <td style={{ padding: '6px 8px', color: '#dc2626', fontSize: 11 }}>
                      {o.procurement_needed.length > 0
                        ? o.procurement_needed.map((p: any) => `${p.material_name}: ${p.shortfall_cft?.toFixed(1)} CFT`).join(', ')
                        : <span style={{ color: '#16a34a' }}>None</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {showAddStock && (
        <AddStockModal
          onClose={() => setShowAddStock(false)}
          onSaved={handleStockAdded}
        />
      )}
    </div>
  );
}

// ── Styles ─────────────────────────────────────────────────────────────────

const labelStyle: React.CSSProperties = { display: 'block', fontSize: 12, color: '#374151', marginBottom: 4, marginTop: 12 };
const inputStyle: React.CSSProperties = { width: '100%', padding: '8px 10px', fontSize: 13, border: '1px solid #d1d5db', borderRadius: 6, boxSizing: 'border-box' };
const primaryBtnStyle: React.CSSProperties = { padding: '8px 18px', fontSize: 13, background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer' };
const cancelBtnStyle: React.CSSProperties = { padding: '8px 18px', fontSize: 13, background: '#f3f4f6', color: '#374151', border: '1px solid #d1d5db', borderRadius: 6, cursor: 'pointer' };
const thStyle: React.CSSProperties = { textAlign: 'left', padding: '10px 12px', fontSize: 11, color: '#6b7280', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em' };
const tdStyle: React.CSSProperties = { padding: '8px 12px' };
