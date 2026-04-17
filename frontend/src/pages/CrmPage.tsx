import React, { useEffect, useState, useCallback, useRef } from 'react';
import { crmApi, mastersApi } from '../api/client';

// ── Shared styles ──────────────────────────────────────────────────────────
const inp: React.CSSProperties = { width: '100%', padding: '7px 10px', fontSize: 13, border: '1px solid #d1d5db', borderRadius: 6, boxSizing: 'border-box' };
const lbl: React.CSSProperties = { display: 'block', fontSize: 11, color: '#6b7280', marginBottom: 3, marginTop: 10, textTransform: 'uppercase', letterSpacing: '0.04em' };
const btnPrimary: React.CSSProperties = { padding: '7px 16px', fontSize: 13, background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer' };
const btnGhost: React.CSSProperties = { padding: '7px 16px', fontSize: 13, background: '#f3f4f6', color: '#374151', border: '1px solid #d1d5db', borderRadius: 6, cursor: 'pointer' };
const btnSm = (color = '#2563eb', bg = '#eff6ff', border = '#bfdbfe'): React.CSSProperties => ({ padding: '3px 8px', fontSize: 11, background: bg, color, border: `1px solid ${border}`, borderRadius: 4, cursor: 'pointer' });
const th: React.CSSProperties = { textAlign: 'left', padding: '9px 12px', fontSize: 11, color: '#6b7280', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em', background: '#f9fafb', borderBottom: '1px solid #e5e7eb' };
const td: React.CSSProperties = { padding: '8px 12px', fontSize: 13, borderBottom: '1px solid #f3f4f6' };

const STATES = ['Andhra Pradesh','Arunachal Pradesh','Assam','Bihar','Chhattisgarh','Goa','Gujarat','Haryana','Himachal Pradesh','Jharkhand','Karnataka','Kerala','Madhya Pradesh','Maharashtra','Manipur','Meghalaya','Mizoram','Nagaland','Odisha','Punjab','Rajasthan','Sikkim','Tamil Nadu','Telangana','Tripura','Uttar Pradesh','Uttarakhand','West Bengal','Delhi','Jammu & Kashmir','Ladakh','Puducherry'];

// ── Contact panel ──────────────────────────────────────────────────────────
function ContactsPanel({ entityId, roles }: { entityId: string; roles: any[] }) {
  const [contacts, setContacts] = useState<any[]>([]);
  const [form, setForm] = useState<any>({});
  const [editing, setEditing] = useState<string | null>(null);
  const load = useCallback(() => crmApi.listContacts('CUSTOMER', entityId).then(setContacts), [entityId]);
  useEffect(() => { load(); }, [load]);

  const save = async () => {
    const payload = { ...form, entity_type: 'CUSTOMER', entity_id: entityId };
    if (editing === 'new') await crmApi.createContact(payload);
    else await crmApi.updateContact(editing!, payload);
    setEditing(null); setForm({}); load();
  };

  const f = (k: string) => (e: any) => setForm((p: any) => ({ ...p, [k]: e.target.value }));

  return (
    <div style={{ marginTop: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: '#374151' }}>Contacts</div>
        <button onClick={() => { setForm({}); setEditing('new'); }} style={{ ...btnSm(), fontSize: 11 }}>+ Add</button>
      </div>
      {editing && (
        <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 6, padding: 12, marginBottom: 10 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
            <div><label style={lbl}>First Name *</label><input style={inp} value={form.first_name || ''} onChange={f('first_name')} /></div>
            <div><label style={lbl}>Last Name</label><input style={inp} value={form.last_name || ''} onChange={f('last_name')} /></div>
            <div>
              <label style={lbl}>Role</label>
              <select style={inp} value={form.role || ''} onChange={f('role')}>
                <option value="">Select…</option>
                {roles.map((r) => <option key={r.id} value={r.name}>{r.name}</option>)}
              </select>
            </div>
            <div><label style={lbl}>Email</label><input style={inp} value={form.email || ''} onChange={f('email')} /></div>
            <div><label style={lbl}>Phone</label><input style={inp} value={form.phone || ''} onChange={f('phone')} /></div>
            <div><label style={lbl}>WhatsApp</label><input style={inp} value={form.whatsapp || ''} onChange={f('whatsapp')} /></div>
          </div>
          <div style={{ marginTop: 8, display: 'flex', alignItems: 'center', gap: 8 }}>
            <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 4 }}>
              <input type="checkbox" checked={!!form.is_primary} onChange={(e) => setForm((p: any) => ({ ...p, is_primary: e.target.checked }))} />
              Primary contact (To field)
            </label>
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <button onClick={save} style={{ ...btnPrimary, padding: '5px 14px', fontSize: 12 }}>Save</button>
            <button onClick={() => { setEditing(null); setForm({}); }} style={{ ...btnGhost, padding: '5px 12px', fontSize: 12 }}>Cancel</button>
          </div>
        </div>
      )}
      {contacts.length === 0 && !editing && <div style={{ fontSize: 12, color: '#9ca3af' }}>No contacts yet.</div>}
      {contacts.map((c) => (
        <div key={c.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 10px', background: c.is_primary ? '#eff6ff' : '#f9fafb', borderRadius: 5, marginBottom: 4, border: `1px solid ${c.is_primary ? '#bfdbfe' : '#e5e7eb'}` }}>
          <div>
            <span style={{ fontWeight: 600, fontSize: 13 }}>{c.first_name} {c.last_name || ''}</span>
            {c.role && <span style={{ fontSize: 11, color: '#6b7280', marginLeft: 6 }}>{c.role}</span>}
            {c.is_primary && <span style={{ fontSize: 10, background: '#2563eb', color: '#fff', borderRadius: 8, padding: '1px 6px', marginLeft: 6 }}>Primary</span>}
            <div style={{ fontSize: 11, color: '#6b7280' }}>{[c.email, c.phone, c.whatsapp && `WA: ${c.whatsapp}`].filter(Boolean).join(' · ')}</div>
          </div>
          <button onClick={() => { setForm({ ...c }); setEditing(c.id); }} style={btnSm()}>Edit</button>
        </div>
      ))}
    </div>
  );
}

// ── Locations panel ────────────────────────────────────────────────────────
function LocationsPanel({ entityId }: { entityId: string }) {
  const [locations, setLocations] = useState<any[]>([]);
  const [form, setForm] = useState<any>({ location_type: 'COMMUNICATION', country: 'India' });
  const [editing, setEditing] = useState<string | null>(null);
  const load = useCallback(() => crmApi.listLocations('CUSTOMER', entityId).then(setLocations), [entityId]);
  useEffect(() => { load(); }, [load]);

  const save = async () => {
    const payload = { ...form, entity_type: 'CUSTOMER', entity_id: entityId };
    if (editing === 'new') await crmApi.createLocation(payload);
    else await crmApi.updateLocation(editing!, payload);
    setEditing(null); setForm({ location_type: 'COMMUNICATION', country: 'India' }); load();
  };

  const f = (k: string) => (e: any) => setForm((p: any) => ({ ...p, [k]: e.target.value }));

  return (
    <div style={{ marginTop: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: '#374151' }}>Locations</div>
        <button onClick={() => { setForm({ location_type: 'COMMUNICATION', country: 'India' }); setEditing('new'); }} style={btnSm()}>+ Add</button>
      </div>
      {editing && (
        <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 6, padding: 12, marginBottom: 10 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <div>
              <label style={lbl}>Type</label>
              <select style={inp} value={form.location_type} onChange={f('location_type')}>
                <option value="COMMUNICATION">Communication</option>
                <option value="DELIVERY">Delivery</option>
              </select>
            </div>
            <div><label style={lbl}>Label</label><input style={inp} value={form.label || ''} onChange={f('label')} placeholder="e.g. Head Office" /></div>
            <div style={{ gridColumn: '1/-1' }}><label style={lbl}>Address Line 1</label><input style={inp} value={form.address_line1 || ''} onChange={f('address_line1')} /></div>
            <div style={{ gridColumn: '1/-1' }}><label style={lbl}>Address Line 2</label><input style={inp} value={form.address_line2 || ''} onChange={f('address_line2')} /></div>
            <div><label style={lbl}>City</label><input style={inp} value={form.city || ''} onChange={f('city')} /></div>
            <div>
              <label style={lbl}>State</label>
              <select style={inp} value={form.state || ''} onChange={f('state')}>
                <option value="">Select…</option>
                {STATES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div><label style={lbl}>Pincode</label><input style={inp} value={form.pincode || ''} onChange={f('pincode')} /></div>
          </div>
          <div style={{ marginTop: 8 }}>
            <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 4 }}>
              <input type="checkbox" checked={!!form.is_primary} onChange={(e) => setForm((p: any) => ({ ...p, is_primary: e.target.checked }))} />
              Primary for this type
            </label>
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <button onClick={save} style={{ ...btnPrimary, padding: '5px 14px', fontSize: 12 }}>Save</button>
            <button onClick={() => { setEditing(null); }} style={{ ...btnGhost, padding: '5px 12px', fontSize: 12 }}>Cancel</button>
          </div>
        </div>
      )}
      {['COMMUNICATION', 'DELIVERY'].map((type) => {
        const locs = locations.filter((l) => l.location_type === type);
        return (
          <div key={type} style={{ marginBottom: 8 }}>
            <div style={{ fontSize: 11, fontWeight: 600, color: '#6b7280', marginBottom: 4 }}>{type}</div>
            {locs.length === 0 && <div style={{ fontSize: 11, color: '#9ca3af' }}>None added.</div>}
            {locs.map((l) => (
              <div key={l.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', padding: '6px 10px', background: l.is_primary ? '#f0fdf4' : '#f9fafb', borderRadius: 5, marginBottom: 3, border: `1px solid ${l.is_primary ? '#bbf7d0' : '#e5e7eb'}` }}>
                <div style={{ fontSize: 12 }}>
                  {l.label && <span style={{ fontWeight: 600 }}>{l.label}: </span>}
                  {[l.address_line1, l.address_line2, l.city, l.state, l.pincode].filter(Boolean).join(', ')}
                  {l.is_primary && <span style={{ fontSize: 10, background: '#16a34a', color: '#fff', borderRadius: 8, padding: '1px 6px', marginLeft: 6 }}>Primary</span>}
                </div>
                <button onClick={() => { setForm({ ...l }); setEditing(l.id); }} style={btnSm()}>Edit</button>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

// ── Preferred products panel ───────────────────────────────────────────────
function PreferredProductsPanel({ customerId, products }: { customerId: string; products: any[] }) {
  const [items, setItems] = useState<any[]>([]);
  const [form, setForm] = useState<any>({});
  const [editing, setEditing] = useState<string | null>(null);
  const load = useCallback(() => crmApi.listPreferredProducts(customerId).then(setItems), [customerId]);
  useEffect(() => { load(); }, [load]);

  const save = async () => {
    const payload = { ...form, customer_id: customerId };
    if (editing === 'new') await crmApi.createPreferredProduct(payload);
    else await crmApi.updatePreferredProduct(editing!, payload);
    setEditing(null); setForm({}); load();
  };

  const f = (k: string) => (e: any) => setForm((p: any) => ({ ...p, [k]: e.target.value }));

  return (
    <div style={{ marginTop: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: '#374151' }}>Preferred Products</div>
        <button onClick={() => { setForm({}); setEditing('new'); }} style={btnSm('#7c3aed', '#fdf4ff', '#e9d5ff')}>+ Add</button>
      </div>
      {editing && (
        <div style={{ background: '#fdf4ff', border: '1px solid #e9d5ff', borderRadius: 6, padding: 12, marginBottom: 10 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
            <div>
              <label style={lbl}>Product</label>
              <select style={inp} value={form.product_id || ''} onChange={f('product_id')}>
                <option value="">Select or describe below…</option>
                {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            <div><label style={lbl}>Description (if not in master)</label><input style={inp} value={form.product_description || ''} onChange={f('product_description')} /></div>
            <div><label style={lbl}>Target Price (₹/unit)</label><input style={inp} type="number" value={form.target_price || ''} onChange={f('target_price')} /></div>
            <div><label style={lbl}>Est. Monthly Qty</label><input style={inp} type="number" value={form.estimated_monthly_qty || ''} onChange={f('estimated_monthly_qty')} /></div>
            <div style={{ gridColumn: '2/-1' }}><label style={lbl}>Notes</label><input style={inp} value={form.notes || ''} onChange={f('notes')} /></div>
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <button onClick={save} style={{ ...btnPrimary, padding: '5px 14px', fontSize: 12 }}>Save</button>
            <button onClick={() => setEditing(null)} style={{ ...btnGhost, padding: '5px 12px', fontSize: 12 }}>Cancel</button>
          </div>
        </div>
      )}
      {items.map((pp) => (
        <div key={pp.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 10px', background: '#fdf4ff', borderRadius: 5, marginBottom: 4, border: '1px solid #e9d5ff' }}>
          <div>
            <span style={{ fontWeight: 600, fontSize: 13 }}>{pp.product_name || pp.product_description || '—'}</span>
            {pp.target_price && <span style={{ fontSize: 12, color: '#7c3aed', marginLeft: 8 }}>₹{pp.target_price}/unit</span>}
            {pp.estimated_monthly_qty && <span style={{ fontSize: 11, color: '#6b7280', marginLeft: 8 }}>{pp.estimated_monthly_qty} units/mo</span>}
          </div>
          <div style={{ display: 'flex', gap: 5 }}>
            <button onClick={() => { setForm({ ...pp }); setEditing(pp.id); }} style={btnSm('#7c3aed', '#fdf4ff', '#e9d5ff')}>Edit</button>
            <button onClick={async () => { await crmApi.deletePreferredProduct(pp.id); load(); }} style={btnSm('#dc2626', '#fef2f2', '#fca5a5')}>Remove</button>
          </div>
        </div>
      ))}
    </div>
  );
}

// ── Research panel ─────────────────────────────────────────────────────────
function ResearchPanel({ customerId }: { customerId: string }) {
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
    <div style={{ marginTop: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: '#374151' }}>Company Research</div>
        <button onClick={run} disabled={running} style={{ ...btnSm('#d97706', '#fffbeb', '#fde68a'), fontSize: 11 }}>
          {running ? 'Researching…' : '🔍 Run Research'}
        </button>
      </div>
      {data?.company_profile && (
        <div style={{ background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 6, padding: 10, fontSize: 13, marginBottom: 10, lineHeight: 1.6 }}>
          <div style={{ fontSize: 11, fontWeight: 600, color: '#92400e', marginBottom: 4 }}>Company Profile</div>
          {data.company_profile}
          {data.last_researched_at && <div style={{ fontSize: 10, color: '#9ca3af', marginTop: 4 }}>Last updated: {new Date(data.last_researched_at).toLocaleDateString()}</div>}
        </div>
      )}
      {data?.notes?.length > 0 && (
        <div>
          <div style={{ fontSize: 11, fontWeight: 600, color: '#6b7280', marginBottom: 4 }}>Research History</div>
          {data.notes.slice(0, 3).map((n: any) => (
            <div key={n.id} style={{ background: '#f9fafb', border: '1px solid #e5e7eb', borderRadius: 5, padding: '6px 10px', marginBottom: 4, fontSize: 12 }}>
              <div style={{ fontSize: 10, color: '#9ca3af', marginBottom: 2 }}>{n.researched_at ? new Date(n.researched_at).toLocaleString() : ''} · {n.source}</div>
              <div style={{ color: '#374151', whiteSpace: 'pre-wrap', maxHeight: 80, overflow: 'hidden' }}>{n.content.slice(0, 300)}{n.content.length > 300 ? '…' : ''}</div>
            </div>
          ))}
        </div>
      )}
      {!data?.company_profile && !data?.notes?.length && (
        <div style={{ fontSize: 12, color: '#9ca3af' }}>No research yet. Click "Run Research" to gather company information.</div>
      )}
    </div>
  );
}

// ── Main CRM page ──────────────────────────────────────────────────────────
export function CrmPage() {
  const [leads, setLeads] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [roles, setRoles] = useState<any[]>([]);
  const [filterType, setFilterType] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<Record<string, string>>({});
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<any>({ entity_type: 'LEAD', lead_status: 'ACTIVE', research_frequency: 'MONTHLY', followup_frequency_days: 7, max_followups: 3 });
  const [saving, setSaving] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<any>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const params: any = {};
    if (filterType) params.entity_type = filterType;
    if (filterStatus) params.lead_status = filterStatus;
    const [l, p, r] = await Promise.all([
      crmApi.listLeads(params),
      mastersApi.getProducts(),
      crmApi.listContactRoles(),
    ]);
    setLeads(l); setProducts(p); setRoles(r);
  }, [filterType, filterStatus]);

  useEffect(() => { load(); }, [load]);

  const openAdd = () => {
    setForm({ entity_type: 'LEAD', lead_status: 'ACTIVE', research_frequency: 'MONTHLY', followup_frequency_days: 7, max_followups: 3 });
    setEditingId(null); setShowForm(true);
  };

  const openEdit = (row: any) => {
    setForm({ ...row }); setEditingId(row.id); setShowForm(true);
  };

  const save = async () => {
    setSaving(true);
    try {
      if (editingId) await crmApi.updateLead(editingId, form);
      else await crmApi.createLead(form);
      setShowForm(false); await load();
    } finally { setSaving(false); }
  };

  const doImport = async () => {
    if (!importFile) return;
    setImporting(true);
    try {
      const res = await crmApi.bulkImportLeads(importFile);
      setImportResult(res); setImportFile(null); await load();
    } finally { setImporting(false); }
  };

  const f = (k: string) => (e: any) => setForm((p: any) => ({ ...p, [k]: e.target.value }));
  const tabFor = (id: string) => activeTab[id] || 'contacts';
  const setTab = (id: string, tab: string) => setActiveTab((p) => ({ ...p, [id]: tab }));

  const typeColor = (t: string) => t === 'LEAD' ? { bg: '#fffbeb', color: '#92400e', border: '#fde68a' } : { bg: '#f0fdf4', color: '#15803d', border: '#bbf7d0' };
  const statusColor = (s: string) => s === 'ACTIVE' ? '#16a34a' : s === 'CONVERTED' ? '#2563eb' : '#9ca3af';

  return (
    <div style={{ padding: 24 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
        <div>
          <div style={{ fontSize: 18, fontWeight: 700 }}>CRM — Leads & Customers</div>
          <div style={{ fontSize: 13, color: '#6b7280', marginTop: 2 }}>Manage leads, customers, contacts, locations and research.</div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button onClick={() => fileRef.current?.click()} style={{ ...btnGhost, fontSize: 12 }}>📥 Import CSV</button>
          <input ref={fileRef} type="file" accept=".csv" style={{ display: 'none' }} onChange={(e) => setImportFile(e.target.files?.[0] || null)} />
          {importFile && <button onClick={doImport} disabled={importing} style={{ ...btnPrimary, fontSize: 12 }}>{importing ? 'Importing…' : `Import "${importFile.name}"`}</button>}
          <button onClick={openAdd} style={btnPrimary}>+ Add Lead</button>
        </div>
      </div>

      {importResult && (
        <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 6, padding: 10, marginBottom: 16, fontSize: 13 }}>
          Imported {importResult.created} leads. {importResult.errors?.length > 0 && `${importResult.errors.length} errors.`}
          <button onClick={() => setImportResult(null)} style={{ marginLeft: 12, fontSize: 11, background: 'none', border: 'none', cursor: 'pointer', color: '#6b7280' }}>✕</button>
        </div>
      )}

      {/* Filters */}
      <div style={{ display: 'flex', gap: 10, marginBottom: 16 }}>
        <select style={{ ...inp, width: 160 }} value={filterType} onChange={(e) => setFilterType(e.target.value)}>
          <option value="">All types</option>
          <option value="LEAD">Leads</option>
          <option value="CUSTOMER">Customers</option>
        </select>
        <select style={{ ...inp, width: 160 }} value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)}>
          <option value="">All statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="INACTIVE">Inactive</option>
          <option value="CONVERTED">Converted</option>
        </select>
      </div>

      {/* Add/Edit form */}
      {showForm && (
        <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: 20, marginBottom: 20 }}>
          <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 12 }}>{editingId ? 'Edit' : 'New Lead / Customer'}</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
            <div><label style={lbl}>Name *</label><input style={inp} value={form.name || ''} onChange={f('name')} /></div>
            <div>
              <label style={lbl}>Type</label>
              <select style={inp} value={form.entity_type} onChange={f('entity_type')}>
                <option value="LEAD">Lead</option>
                <option value="CUSTOMER">Customer</option>
              </select>
            </div>
            <div>
              <label style={lbl}>Status</label>
              <select style={inp} value={form.lead_status || 'ACTIVE'} onChange={f('lead_status')}>
                <option value="ACTIVE">Active</option>
                <option value="INACTIVE">Inactive</option>
              </select>
            </div>
            <div><label style={lbl}>GST Number</label><input style={inp} value={form.gst_number || ''} onChange={f('gst_number')} /></div>
            <div><label style={lbl}>Current Supplier</label><input style={inp} value={form.current_supplier || ''} onChange={f('current_supplier')} /></div>
            <div><label style={lbl}>Annual Spend Estimate (₹)</label><input style={inp} type="number" value={form.annual_spend_estimate || ''} onChange={f('annual_spend_estimate')} /></div>
            <div>
              <label style={lbl}>Research Frequency</label>
              <select style={inp} value={form.research_frequency || 'MONTHLY'} onChange={f('research_frequency')}>
                <option value="MONTHLY">Monthly</option>
                <option value="QUARTERLY">Quarterly</option>
              </select>
            </div>
            <div><label style={lbl}>Follow-up Every (days)</label><input style={inp} type="number" value={form.followup_frequency_days || 7} onChange={f('followup_frequency_days')} /></div>
            <div><label style={lbl}>Max Follow-ups</label><input style={inp} type="number" value={form.max_followups || 3} onChange={f('max_followups')} /></div>
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
            <button onClick={save} disabled={saving} style={btnPrimary}>{saving ? 'Saving…' : 'Save'}</button>
            <button onClick={() => setShowForm(false)} style={btnGhost}>Cancel</button>
          </div>
        </div>
      )}

      {/* Table */}
      <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 8, overflow: 'hidden' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <th style={th}>Name</th>
              <th style={th}>Type</th>
              <th style={th}>Status</th>
              <th style={th}>Current Supplier</th>
              <th style={th}>Annual Spend</th>
              <th style={th}>Last Researched</th>
              <th style={th}></th>
            </tr>
          </thead>
          <tbody>
            {leads.map((row) => {
              const tc = typeColor(row.entity_type);
              const isExpanded = expanded === row.id;
              return (
                <React.Fragment key={row.id}>
                  <tr style={{ opacity: row.is_active ? 1 : 0.5 }}>
                    <td style={{ ...td, fontWeight: 600 }}>{row.name}</td>
                    <td style={td}>
                      <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 10, background: tc.bg, color: tc.color, border: `1px solid ${tc.border}`, fontWeight: 700 }}>{row.entity_type}</span>
                    </td>
                    <td style={td}>
                      <span style={{ fontSize: 11, color: statusColor(row.lead_status), fontWeight: 600 }}>{row.lead_status || '—'}</span>
                    </td>
                    <td style={{ ...td, color: '#6b7280' }}>{row.current_supplier || '—'}</td>
                    <td style={td}>{row.annual_spend_estimate ? `₹${Number(row.annual_spend_estimate).toLocaleString()}` : '—'}</td>
                    <td style={{ ...td, color: '#9ca3af', fontSize: 12 }}>{row.last_researched_at ? new Date(row.last_researched_at).toLocaleDateString() : '—'}</td>
                    <td style={{ ...td, display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                      <button onClick={() => { setExpanded(isExpanded ? null : row.id); }} style={btnSm()}>
                        {isExpanded ? '▲ Close' : '▼ Details'}
                      </button>
                      <button onClick={() => openEdit(row)} style={btnSm()}>Edit</button>
                      {row.entity_type === 'LEAD' && (
                        <button onClick={async () => { await crmApi.convertLead(row.id); load(); }} style={btnSm('#16a34a', '#f0fdf4', '#bbf7d0')}>Convert</button>
                      )}
                      <button onClick={async () => { await crmApi.toggleLeadActive(row.id); load(); }}
                        style={row.is_active ? btnSm('#92400e', '#fef9c3', '#fde68a') : btnSm('#16a34a', '#f0fdf4', '#bbf7d0')}>
                        {row.is_active ? 'Disable' : 'Enable'}
                      </button>
                    </td>
                  </tr>
                  {isExpanded && (
                    <tr>
                      <td colSpan={7} style={{ padding: 0, background: '#f8fafc', borderBottom: '2px solid #e5e7eb' }}>
                        <div style={{ padding: '16px 24px' }}>
                          {/* Sub-tabs */}
                          <div style={{ display: 'flex', gap: 0, borderBottom: '1px solid #e5e7eb', marginBottom: 16 }}>
                            {['contacts', 'locations', 'products', 'research'].map((tab) => (
                              <button key={tab} onClick={() => setTab(row.id, tab)}
                                style={{ padding: '6px 14px', fontSize: 12, fontWeight: tabFor(row.id) === tab ? 700 : 400, color: tabFor(row.id) === tab ? '#1d4ed8' : '#6b7280', background: 'transparent', border: 'none', borderBottom: tabFor(row.id) === tab ? '2px solid #1d4ed8' : '2px solid transparent', cursor: 'pointer', textTransform: 'capitalize' }}>
                                {tab}
                              </button>
                            ))}
                          </div>
                          {tabFor(row.id) === 'contacts' && <ContactsPanel entityId={row.id} roles={roles} />}
                          {tabFor(row.id) === 'locations' && <LocationsPanel entityId={row.id} />}
                          {tabFor(row.id) === 'products' && <PreferredProductsPanel customerId={row.id} products={products} />}
                          {tabFor(row.id) === 'research' && <ResearchPanel customerId={row.id} />}
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
            {leads.length === 0 && (
              <tr><td colSpan={7} style={{ ...td, textAlign: 'center', color: '#9ca3af', padding: 32 }}>No leads or customers yet.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
