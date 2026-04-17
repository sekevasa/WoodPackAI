import React, { useEffect, useState, useCallback } from 'react';
import { knowledgeApi } from '../api/client';

const inp: React.CSSProperties = { width: '100%', padding: '7px 10px', fontSize: 13, border: '1px solid #d1d5db', borderRadius: 6, boxSizing: 'border-box' };
const lbl: React.CSSProperties = { display: 'block', fontSize: 11, color: '#6b7280', marginBottom: 3, marginTop: 10, textTransform: 'uppercase', letterSpacing: '0.04em' };
const th: React.CSSProperties = { textAlign: 'left', padding: '9px 12px', fontSize: 11, color: '#6b7280', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em', background: '#f9fafb', borderBottom: '1px solid #e5e7eb' };
const td: React.CSSProperties = { padding: '8px 12px', fontSize: 13, borderBottom: '1px solid #f3f4f6' };

const AGENT_OPTIONS = ['ALL', 'SALES', 'PRODUCTION', 'PROCUREMENT'];
const CATEGORY_OPTIONS = ['param', 'note'];

const AGENT_COLORS: Record<string, string> = {
  ALL: '#6b7280', SALES: '#2563eb', PRODUCTION: '#16a34a', PROCUREMENT: '#d97706',
};

const PARAM_EXAMPLES = [
  { agent: 'PRODUCTION', key: 'qc_buffer_days', value: '1', hint: 'Days added after last job for QC' },
  { agent: 'PROCUREMENT', key: 'preferred_supplier_price_tolerance_pct', value: '15', hint: 'Max % premium to pay for preferred supplier' },
  { agent: 'SALES', key: 'default_payment_terms', value: '50% advance, 50% on delivery', hint: 'Default payment terms in quotes' },
  { agent: 'SALES', key: 'gst_rate_pct', value: '18', hint: 'GST rate applied to quotes' },
];

const NOTE_EXAMPLES = [
  'Always prefer heat-treated material for export orders',
  'Customer ABC requires delivery on Tuesdays only',
  'Avoid Supplier Y for pine — quality issues reported',
  'Add 10% buffer to all quoted quantities for wastage',
];

export function AgentConfigPage() {
  const [entries, setEntries] = useState<any[]>([]);
  const [filterAgent, setFilterAgent] = useState('');
  const [filterCategory, setFilterCategory] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<any | null>(null);
  const [form, setForm] = useState({ agent: 'ALL', category: 'note', key: '', value: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const data = await knowledgeApi.list(
      filterAgent || filterCategory
        ? { agent: filterAgent || undefined, category: filterCategory || undefined }
        : undefined
    );
    setEntries(data);
  }, [filterAgent, filterCategory]);

  useEffect(() => { load(); }, [load]);

  const openAdd = () => {
    setForm({ agent: 'ALL', category: 'note', key: '', value: '' });
    setEditing(null);
    setShowForm(true);
    setError('');
  };

  const openEdit = (e: any) => {
    setForm({ agent: e.agent, category: e.category, key: e.key, value: e.value });
    setEditing(e.id);
    setShowForm(true);
    setError('');
  };

  const save = async () => {
    if (!form.key.trim() || !form.value.trim()) { setError('Key and value are required'); return; }
    setSaving(true); setError('');
    try {
      if (editing) await knowledgeApi.update(editing, form);
      else await knowledgeApi.create(form);
      setShowForm(false); setEditing(null);
      await load();
    } catch (e: any) {
      setError(e?.response?.data?.detail || 'Save failed');
    } finally { setSaving(false); }
  };

  const toggle = async (id: string) => {
    await knowledgeApi.toggle(id);
    load();
  };

  const remove = async (id: string) => {
    if (!window.confirm('Delete this entry?')) return;
    await knowledgeApi.delete(id);
    load();
  };

  const applyExample = (ex: typeof PARAM_EXAMPLES[0]) => {
    setForm({ agent: ex.agent, category: 'param', key: ex.key, value: ex.value });
    setShowForm(true);
  };

  const f = (k: string) => (e: any) => setForm((p) => ({ ...p, [k]: e.target.value }));

  return (
    <div style={{ padding: 24, maxWidth: 1100 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
        <div>
          <div style={{ fontSize: 18, fontWeight: 700 }}>Agent Configuration</div>
          <div style={{ fontSize: 13, color: '#6b7280', marginTop: 2 }}>
            Manage knowledge entries that shape agent behavior. Params are used directly in code; notes are injected into the agent's reasoning context.
          </div>
        </div>
        <button onClick={openAdd} style={{ padding: '8px 18px', background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontWeight: 600, fontSize: 13 }}>
          + Add Entry
        </button>
      </div>

      {/* Add/Edit form */}
      {showForm && (
        <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: 20, marginBottom: 20 }}>
          <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 12 }}>{editing ? 'Edit Entry' : 'New Knowledge Entry'}</div>
          {error && <div style={{ color: '#dc2626', fontSize: 12, marginBottom: 8 }}>{error}</div>}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div>
              <label style={lbl}>Agent</label>
              <select style={inp} value={form.agent} onChange={f('agent')}>
                {AGENT_OPTIONS.map((a) => <option key={a} value={a}>{a}</option>)}
              </select>
            </div>
            <div>
              <label style={lbl}>Category</label>
              <select style={inp} value={form.category} onChange={f('category')}>
                {CATEGORY_OPTIONS.map((c) => <option key={c} value={c}>{c === 'param' ? 'param — used in code' : 'note — injected into LLM context'}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label style={lbl}>Key {form.category === 'param' ? '(snake_case identifier)' : '(short label)'}</label>
            <input style={inp} value={form.key} onChange={f('key')} placeholder={form.category === 'param' ? 'e.g. qc_buffer_days' : 'e.g. customer_abc_preference'} />
          </div>
          <div>
            <label style={lbl}>Value {form.category === 'note' ? '(free-text instruction)' : ''}</label>
            {form.category === 'note'
              ? <textarea style={{ ...inp, minHeight: 72, resize: 'vertical' }} value={form.value} onChange={f('value')} placeholder="e.g. Always prefer heat-treated material for export orders" />
              : <input style={inp} value={form.value} onChange={f('value')} placeholder="e.g. 1" />
            }
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
            <button onClick={save} disabled={saving} style={{ padding: '7px 18px', background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontWeight: 600, fontSize: 13 }}>
              {saving ? 'Saving…' : 'Save'}
            </button>
            <button onClick={() => { setShowForm(false); setEditing(null); }} style={{ padding: '7px 16px', background: '#f3f4f6', color: '#374151', border: '1px solid #d1d5db', borderRadius: 6, cursor: 'pointer', fontSize: 13 }}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Filters */}
      <div style={{ display: 'flex', gap: 10, marginBottom: 16 }}>
        <select style={{ ...inp, width: 160 }} value={filterAgent} onChange={(e) => setFilterAgent(e.target.value)}>
          <option value="">All agents</option>
          {AGENT_OPTIONS.map((a) => <option key={a} value={a}>{a}</option>)}
        </select>
        <select style={{ ...inp, width: 160 }} value={filterCategory} onChange={(e) => setFilterCategory(e.target.value)}>
          <option value="">All categories</option>
          <option value="param">param</option>
          <option value="note">note</option>
        </select>
      </div>

      {/* Table */}
      <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 8, overflow: 'hidden', marginBottom: 32 }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <th style={th}>Agent</th>
              <th style={th}>Category</th>
              <th style={th}>Key</th>
              <th style={th}>Value</th>
              <th style={th}>Source</th>
              <th style={th}>Status</th>
              <th style={th}></th>
            </tr>
          </thead>
          <tbody>
            {entries.length === 0 && (
              <tr><td colSpan={7} style={{ ...td, textAlign: 'center', color: '#9ca3af', padding: 32 }}>No entries yet. Add your first knowledge entry above.</td></tr>
            )}
            {entries.map((e) => (
              <tr key={e.id} style={{ opacity: e.is_active ? 1 : 0.45 }}>
                <td style={td}>
                  <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 10, background: `${AGENT_COLORS[e.agent]}20`, color: AGENT_COLORS[e.agent], fontWeight: 700 }}>{e.agent}</span>
                </td>
                <td style={td}>
                  <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 10, background: e.category === 'param' ? '#eff6ff' : '#fdf4ff', color: e.category === 'param' ? '#2563eb' : '#7c3aed', fontWeight: 600 }}>{e.category}</span>
                </td>
                <td style={{ ...td, fontFamily: 'monospace', fontSize: 12, color: '#374151' }}>{e.key}</td>
                <td style={{ ...td, maxWidth: 320 }}>
                  <div style={{ fontSize: 12, color: '#374151', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{e.value}</div>
                </td>
                <td style={{ ...td, fontSize: 11, color: '#9ca3af' }}>{e.source}</td>
                <td style={td}>
                  <span style={{ fontSize: 11, padding: '2px 7px', borderRadius: 10, background: e.is_active ? '#dcfce7' : '#f3f4f6', color: e.is_active ? '#16a34a' : '#6b7280', fontWeight: 600 }}>
                    {e.is_active ? 'Active' : 'Disabled'}
                  </span>
                </td>
                <td style={{ ...td, display: 'flex', gap: 5 }}>
                  <button onClick={() => openEdit(e)} style={{ padding: '3px 8px', fontSize: 11, background: '#eff6ff', color: '#2563eb', border: '1px solid #bfdbfe', borderRadius: 4, cursor: 'pointer' }}>Edit</button>
                  <button onClick={() => toggle(e.id)} style={{ padding: '3px 8px', fontSize: 11, borderRadius: 4, cursor: 'pointer', border: '1px solid', ...(e.is_active ? { background: '#fef9c3', color: '#92400e', borderColor: '#fde68a' } : { background: '#f0fdf4', color: '#16a34a', borderColor: '#bbf7d0' }) }}>
                    {e.is_active ? 'Disable' : 'Enable'}
                  </button>
                  <button onClick={() => remove(e.id)} style={{ padding: '3px 8px', fontSize: 11, background: '#fef2f2', color: '#dc2626', border: '1px solid #fca5a5', borderRadius: 4, cursor: 'pointer' }}>Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Examples section */}
      <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 8, padding: 20 }}>
        <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 12 }}>Quick-add examples</div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24 }}>
          <div>
            <div style={{ fontSize: 12, fontWeight: 600, color: '#2563eb', marginBottom: 8 }}>Params (used in code)</div>
            {PARAM_EXAMPLES.map((ex, i) => (
              <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 10px', background: '#f8fafc', borderRadius: 6, marginBottom: 6, border: '1px solid #e2e8f0' }}>
                <div>
                  <div style={{ fontSize: 12, fontFamily: 'monospace', color: '#374151' }}>{ex.agent} / {ex.key} = {ex.value}</div>
                  <div style={{ fontSize: 11, color: '#9ca3af' }}>{ex.hint}</div>
                </div>
                <button onClick={() => applyExample(ex)} style={{ padding: '3px 10px', fontSize: 11, background: '#eff6ff', color: '#2563eb', border: '1px solid #bfdbfe', borderRadius: 4, cursor: 'pointer', flexShrink: 0 }}>Use</button>
              </div>
            ))}
          </div>
          <div>
            <div style={{ fontSize: 12, fontWeight: 600, color: '#7c3aed', marginBottom: 8 }}>Notes (injected into LLM)</div>
            {NOTE_EXAMPLES.map((note, i) => (
              <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 10px', background: '#fdf4ff', borderRadius: 6, marginBottom: 6, border: '1px solid #e9d5ff' }}>
                <div style={{ fontSize: 12, color: '#374151', flex: 1 }}>{note}</div>
                <button onClick={() => { setForm({ agent: 'ALL', category: 'note', key: `note_${i + 1}`, value: note }); setShowForm(true); }}
                  style={{ padding: '3px 10px', fontSize: 11, background: '#fdf4ff', color: '#7c3aed', border: '1px solid #e9d5ff', borderRadius: 4, cursor: 'pointer', flexShrink: 0, marginLeft: 8 }}>Use</button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
