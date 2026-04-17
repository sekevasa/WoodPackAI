import React, { useState } from 'react';
import { importsApi } from '../api/client';
import { downloadTemplate } from '../utils/orderGrid';

const IMPORT_TYPES = [
  {
    key: 'customers', label: 'Customer Master',
    desc: 'name, gst_number, email, phone, address, contact_person',
    headers: ['name', 'gst_number', 'email', 'phone', 'address', 'contact_person'],
  },
  {
    key: 'suppliers', label: 'Supplier Master',
    desc: 'name, gst_number, email, phone, address, contact_person, is_preferred',
    headers: ['name', 'gst_number', 'email', 'phone', 'address', 'contact_person', 'is_preferred'],
  },
  {
    key: 'materials', label: 'Material Catalog',
    desc: 'name, species, grade, unit, material_type, length_mm, width_mm, thickness_mm, cost_per_unit',
    headers: ['name', 'species', 'grade', 'unit', 'material_type', 'length_mm', 'width_mm', 'thickness_mm', 'cost_per_unit'],
  },
  {
    key: 'supplier-materials', label: 'Supplier-Material Mapping',
    desc: 'supplier_name, material_name, unit_price, lead_time_days, min_order_qty, heat_treatment_available',
    headers: ['supplier_name', 'material_name', 'unit_price', 'lead_time_days', 'min_order_qty', 'heat_treatment_available'],
  },
  {
    key: 'machines', label: 'Machine Master',
    desc: 'name, machine_type, capacity_hours_per_day, notes',
    headers: ['name', 'machine_type', 'capacity_hours_per_day', 'notes'],
  },
  {
    key: 'worker-roles', label: 'Worker Roles',
    desc: 'role_name, count, hours_per_day, cost_per_hour',
    headers: ['role_name', 'count', 'hours_per_day', 'cost_per_hour'],
  },
  {
    key: 'products', label: 'Product Catalog',
    desc: 'name, product_type, description, base_price, overhead_pct, margin_pct',
    headers: ['name', 'product_type', 'description', 'base_price', 'overhead_pct', 'margin_pct'],
  },
  {
    key: 'boms', label: 'BOM Master (3 sheets)',
    desc: 'Sheets: BOM, BOM_Items, BOM_Operations — see column guide below',
    headers: ['product_name', 'version', 'is_custom', 'notes'],
  },
  {
    key: 'inventory', label: 'Inventory Snapshot',
    desc: 'material_name, quantity_available, quantity_reserved, quantity_in_seasoning, unit, location',
    headers: ['material_name', 'quantity_available', 'quantity_reserved', 'quantity_in_seasoning', 'unit', 'location'],
  },
];

export function ImportsPage() {
  const [results, setResults] = useState<Record<string, any>>({});
  const [loading, setLoading] = useState<string | null>(null);
  const [tallyResult, setTallyResult] = useState<any>(null);

  const handleFile = async (type: string, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLoading(type);
    try {
      const res = await importsApi.importExcel(type, file);
      setResults((prev) => ({ ...prev, [type]: { success: true, ...res } }));
    } catch (err: any) {
      setResults((prev) => ({ ...prev, [type]: { success: false, error: err.response?.data?.detail || 'Import failed' } }));
    } finally {
      setLoading(null);
      e.target.value = '';
    }
  };

  const tallySync = async () => {
    setLoading('tally');
    try {
      const res = await importsApi.tallySync();
      setTallyResult(res);
    } finally {
      setLoading(null);
    }
  };

  return (
    <div style={{ padding: 24 }}>
      <h2 style={{ margin: '0 0 8px', fontSize: 20, fontWeight: 700 }}>Data Imports</h2>
      <p style={{ color: '#6b7280', fontSize: 13, marginBottom: 24 }}>
        Upload Excel files to load master data. First row must be headers matching the column names shown.
      </p>

      {/* Tally Sync */}
      <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 8, padding: 16, marginBottom: 24 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ fontWeight: 600, fontSize: 14 }}>TallyPrime Sync</div>
            <div style={{ fontSize: 12, color: '#6b7280' }}>Currently using dummy data. Will connect to real Tally when available.</div>
          </div>
          <button
            onClick={tallySync}
            disabled={loading === 'tally'}
            style={{ padding: '8px 16px', background: '#7c3aed', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 13 }}
          >
            {loading === 'tally' ? 'Syncing...' : 'Sync from Tally'}
          </button>
        </div>
        {tallyResult && (
          <div style={{ marginTop: 12, fontSize: 12, color: '#16a34a' }}>
            Synced: {tallyResult.created?.customers} customers, {tallyResult.created?.suppliers} suppliers (source: {tallyResult.source})
          </div>
        )}
      </div>

      {/* Excel imports */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(360px, 1fr))', gap: 16 }}>
        {IMPORT_TYPES.map((t) => {
          const res = results[t.key];
          return (
            <div key={t.key} style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 8, padding: 16 }}>
              <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 4 }}>{t.label}</div>
              <div style={{ fontSize: 11, color: '#6b7280', marginBottom: 12, fontFamily: 'monospace' }}>{t.desc}</div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <label style={{
                  display: 'inline-block', padding: '7px 14px', background: loading === t.key ? '#e5e7eb' : '#1d4ed8',
                  color: loading === t.key ? '#9ca3af' : '#fff', borderRadius: 6, cursor: loading === t.key ? 'not-allowed' : 'pointer', fontSize: 12,
                }}>
                  {loading === t.key ? 'Importing...' : 'Upload .xlsx'}
                  <input type="file" accept=".xlsx" style={{ display: 'none' }} onChange={(e) => handleFile(t.key, e)} disabled={loading === t.key} />
                </label>
                <button
                  onClick={() => downloadTemplate(t.key, t.headers)}
                  style={{ padding: '7px 12px', fontSize: 12, background: '#f3f4f6', color: '#374151', border: '1px solid #d1d5db', borderRadius: 6, cursor: 'pointer' }}
                >
                  ⬇ Template
                </button>
              </div>
              {res && (
                <div style={{ marginTop: 8, fontSize: 12, color: res.success ? '#16a34a' : '#dc2626' }}>
                  {res.success
                    ? `Imported: ${Object.entries(res).filter(([k]) => k !== 'success').map(([k, v]) => `${v} ${k}`).join(', ')}`
                    : res.error}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
