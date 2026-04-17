import React, { useEffect, useState, useCallback } from 'react';
import { pricingApi, mastersApi } from '../api/client';
import { PricingModal } from '../components/PricingModal';

const inp: React.CSSProperties = { width: '100%', padding: '7px 10px', fontSize: 13, border: '1px solid #d1d5db', borderRadius: 6, boxSizing: 'border-box' };
const lbl: React.CSSProperties = { display: 'block', fontSize: 11, color: '#6b7280', marginBottom: 3, marginTop: 10, textTransform: 'uppercase', letterSpacing: '0.04em' };
const btnPrimary: React.CSSProperties = { padding: '7px 16px', fontSize: 13, background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer' };
const btnGhost: React.CSSProperties = { padding: '7px 16px', fontSize: 13, background: '#f3f4f6', color: '#374151', border: '1px solid #d1d5db', borderRadius: 6, cursor: 'pointer' };
const btnDanger: React.CSSProperties = { padding: '4px 10px', fontSize: 11, background: '#fef2f2', color: '#dc2626', border: '1px solid #fca5a5', borderRadius: 4, cursor: 'pointer' };
const btnEdit: React.CSSProperties = { padding: '4px 10px', fontSize: 11, background: '#eff6ff', color: '#2563eb', border: '1px solid #bfdbfe', borderRadius: 4, cursor: 'pointer' };
const th: React.CSSProperties = { textAlign: 'left', padding: '9px 12px', fontSize: 11, color: '#6b7280', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em', background: '#f9fafb', borderBottom: '1px solid #e5e7eb' };
const td: React.CSSProperties = { padding: '8px 12px', fontSize: 13, borderBottom: '1px solid #f3f4f6' };

export function PricingPage() {
  const [mappings, setMappings] = useState<any[]>([]);
  const [prices, setPrices] = useState<Record<string, any>>({});
  const [customers, setCustomers] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [form, setForm] = useState<any>({});
  const [showForm, setShowForm] = useState(false);
  const [configMapping, setConfigMapping] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [filterCustomer, setFilterCustomer] = useState('');

  const load = useCallback(async () => {
    const [m, c, p] = await Promise.all([
      pricingApi.getMappings(filterCustomer ? { customer_id: filterCustomer } : undefined),
      mastersApi.getCustomers(),
      mastersApi.getProducts(),
    ]);
    setMappings(m);
    setCustomers(c);
    setProducts(p);
    // Load prices for active mappings
    const priceMap: Record<string, any> = {};
    await Promise.all(
      m.filter((mp: any) => mp.is_active).map(async (mp: any) => {
        try { priceMap[mp.id] = await pricingApi.calculate(mp.id); } catch { /* no config yet */ }
      })
    );
    setPrices(priceMap);
  }, [filterCustomer]);

  useEffect(() => { load(); }, [load]);

  const createMapping = async () => {
    if (!form.customer_id || !form.product_id) { setError('Select both customer and product'); return; }
    setSaving(true); setError('');
    try {
      await pricingApi.createMapping(form);
      setShowForm(false); setForm({});
      await load();
    } catch (e: any) {
      setError(e?.response?.data?.detail || 'Failed to create mapping');
    } finally { setSaving(false); }
  };

  const toggleActive = async (id: string) => {
    await pricingApi.toggleMappingActive(id);
    load();
  };

  return (
    <div style={{ padding: 24 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700 }}>Pricing</h1>
        <button onClick={() => { setShowForm(true); setError(''); }} style={btnPrimary}>+ New Mapping</button>
      </div>

      {/* Filter */}
      <div style={{ display: 'flex', gap: 10, marginBottom: 16, alignItems: 'center' }}>
        <div style={{ fontSize: 12, color: '#6b7280' }}>Filter by customer:</div>
        <select style={{ ...inp, width: 220 }} value={filterCustomer} onChange={(e) => setFilterCustomer(e.target.value)}>
          <option value="">All customers</option>
          {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>

      {/* New mapping form */}
      {showForm && (
        <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: 16, marginBottom: 20 }}>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 10 }}>New Customer → Product Mapping</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div>
              <label style={lbl}>Customer *</label>
              <select style={inp} value={form.customer_id || ''} onChange={(e) => setForm((p: any) => ({ ...p, customer_id: e.target.value }))}>
                <option value="">Select customer…</option>
                {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div>
              <label style={lbl}>Product *</label>
              <select style={inp} value={form.product_id || ''} onChange={(e) => setForm((p: any) => ({ ...p, product_id: e.target.value }))}>
                <option value="">Select product…</option>
                {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
          </div>
          {error && <div style={{ color: '#dc2626', fontSize: 12, marginTop: 8 }}>{error}</div>}
          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <button onClick={createMapping} disabled={saving} style={btnPrimary}>{saving ? 'Saving…' : 'Create Mapping'}</button>
            <button onClick={() => { setShowForm(false); setError(''); }} style={btnGhost}>Cancel</button>
          </div>
        </div>
      )}

      {/* Mappings table */}
      <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 10, overflow: 'hidden' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <th style={th}>Customer</th>
              <th style={th}>Product</th>
              <th style={th}>Status</th>
              <th style={th}>Std Cost</th>
              <th style={th}>Std Sale Price</th>
              <th style={th}>Del Cost</th>
              <th style={th}>Del Sale Price</th>
              <th style={th}></th>
            </tr>
          </thead>
          <tbody>
            {mappings.length === 0 ? (
              <tr><td colSpan={8} style={{ textAlign: 'center', padding: 32, color: '#9ca3af', fontSize: 13 }}>No mappings yet. Create one to set up pricing.</td></tr>
            ) : mappings.map((m) => {
              const p = prices[m.id];
              const stdCost = p?.master?.subtotal;
              const stdSale = p?.master?.final_price;
              const delCost = p?.delivery?.subtotal;
              const delSale = p?.delivery?.final_price;
              return (
                <tr key={m.id} style={{ opacity: m.is_active ? 1 : 0.5 }}>
                  <td style={td}><span style={{ fontWeight: 600 }}>{m.customer_name}</span></td>
                  <td style={td}>{m.product_name}</td>
                  <td style={td}>
                    <span style={{ fontSize: 10, padding: '2px 7px', borderRadius: 10, background: m.is_active ? '#dcfce7' : '#f3f4f6', color: m.is_active ? '#16a34a' : '#6b7280', fontWeight: 600 }}>
                      {m.is_active ? 'Active' : 'Disabled'}
                    </span>
                  </td>
                  <td style={{ ...td, fontSize: 11 }}>{stdCost != null ? `₹${stdCost.toFixed(2)}` : <span style={{ color: '#d1d5db' }}>—</span>}</td>
                  <td style={{ ...td, fontWeight: 700, color: '#15803d' }}>{stdSale != null ? `₹${stdSale.toFixed(2)}` : <span style={{ color: '#d1d5db', fontWeight: 400 }}>—</span>}</td>
                  <td style={{ ...td, fontSize: 11 }}>{delCost != null ? `₹${delCost.toFixed(2)}` : <span style={{ color: '#d1d5db' }}>—</span>}</td>
                  <td style={{ ...td, fontWeight: 700, color: '#15803d' }}>{delSale != null ? `₹${delSale.toFixed(2)}` : <span style={{ color: '#d1d5db', fontWeight: 400 }}>—</span>}</td>
                  <td style={{ ...td, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button onClick={() => setConfigMapping(m)} style={btnEdit}>⚙ Configure</button>
                    <button onClick={() => toggleActive(m.id)}
                      style={{ padding: '4px 10px', fontSize: 11, borderRadius: 4, cursor: 'pointer', border: '1px solid', ...(m.is_active ? { background: '#fef9c3', color: '#92400e', borderColor: '#fde68a' } : { background: '#f0fdf4', color: '#16a34a', borderColor: '#bbf7d0' }) }}>
                      {m.is_active ? 'Disable' : 'Enable'}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {configMapping && (
        <PricingModal mapping={configMapping} onClose={() => { setConfigMapping(null); load(); }} />
      )}
    </div>
  );
}
