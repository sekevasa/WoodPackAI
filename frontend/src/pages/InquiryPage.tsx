import React, { useEffect, useState } from 'react';
import { agentsApi, mastersApi, portalApi } from '../api/client';

export function InquiryPage() {
  const [products, setProducts] = useState<any[]>([]);
  const [boms, setBoms] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<any>(null);

  const [form, setForm] = useState({
    customer_name: '',
    customer_email: '',
    inquiry_text: '',
    requested_delivery_date: '',
  });

  const [items, setItems] = useState([{ product_id: '', bom_id: '', quantity: 1 }]);
  const [trackingLink, setTrackingLink] = useState<string | null>(null);

  useEffect(() => {
    mastersApi.getProducts().then(setProducts);
    mastersApi.getBoms().then(setBoms);
  }, []);

  const addItem = () => setItems([...items, { product_id: '', bom_id: '', quantity: 1 }]);
  const removeItem = (i: number) => setItems(items.filter((_, idx) => idx !== i));
  const updateItem = (i: number, field: string, value: any) => {
    const updated = [...items];
    updated[i] = { ...updated[i], [field]: value };
    setItems(updated);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setResult(null);
    try {
      const res = await agentsApi.triggerInquiry({
        ...form,
        order_items: items.map((i) => ({ ...i, quantity: Number(i.quantity) })),
      });
      setResult(res);
    } catch (err: any) {
      setResult({ error: err.response?.data?.detail || 'Something went wrong' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ padding: 24, maxWidth: 800 }}>
      <h2 style={{ margin: '0 0 20px', fontSize: 20, fontWeight: 700 }}>New Customer Inquiry</h2>
      <p style={{ color: '#6b7280', fontSize: 13, marginBottom: 20 }}>
        This triggers the Sales → Production → Procurement agent flow.
      </p>

      <form onSubmit={submit}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 16 }}>
          <div>
            <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Customer Name *</label>
            <input
              required value={form.customer_name}
              onChange={(e) => setForm({ ...form, customer_name: e.target.value })}
              style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #d1d5db', fontSize: 13, boxSizing: 'border-box' }}
            />
          </div>
          <div>
            <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Customer Email *</label>
            <input
              required type="email" value={form.customer_email}
              onChange={(e) => setForm({ ...form, customer_email: e.target.value })}
              style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #d1d5db', fontSize: 13, boxSizing: 'border-box' }}
            />
          </div>
        </div>

        <div style={{ marginBottom: 16 }}>
          <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Inquiry Text *</label>
          <textarea
            required value={form.inquiry_text}
            onChange={(e) => setForm({ ...form, inquiry_text: e.target.value })}
            rows={4}
            placeholder="Paste the customer's inquiry email here..."
            style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #d1d5db', fontSize: 13, resize: 'vertical', boxSizing: 'border-box' }}
          />
        </div>

        <div style={{ marginBottom: 16 }}>
          <label style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Requested Delivery Date</label>
          <input
            type="date" value={form.requested_delivery_date}
            onChange={(e) => setForm({ ...form, requested_delivery_date: e.target.value })}
            style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid #d1d5db', fontSize: 13 }}
          />
        </div>

        <div style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <label style={{ fontSize: 12, fontWeight: 600 }}>Order Items</label>
            <button type="button" onClick={addItem} style={{ fontSize: 12, color: '#2563eb', background: 'none', border: 'none', cursor: 'pointer' }}>
              + Add Item
            </button>
          </div>
          {items.map((item, i) => (
            <div key={i} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 80px 32px', gap: 8, marginBottom: 8 }}>
              <select
                value={item.product_id}
                onChange={(e) => updateItem(i, 'product_id', e.target.value)}
                style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid #d1d5db', fontSize: 13 }}
              >
                <option value="">Select Product</option>
                {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <select
                value={item.bom_id}
                onChange={(e) => updateItem(i, 'bom_id', e.target.value)}
                style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid #d1d5db', fontSize: 13 }}
              >
                <option value="">Select BOM</option>
                {boms.map((b) => <option key={b.id} value={b.id}>{b.id.slice(0, 8)}... v{b.version}</option>)}
              </select>
              <input
                type="number" min={1} value={item.quantity}
                onChange={(e) => updateItem(i, 'quantity', e.target.value)}
                style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid #d1d5db', fontSize: 13 }}
              />
              <button type="button" onClick={() => removeItem(i)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#dc2626', fontSize: 16 }}>×</button>
            </div>
          ))}
        </div>

        <button
          type="submit" disabled={loading}
          style={{ padding: '10px 24px', background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontWeight: 600, fontSize: 14 }}
        >
          {loading ? 'Processing...' : 'Run Agent Flow'}
        </button>
      </form>

      {result && (
        <div style={{ marginTop: 24, padding: 16, background: result.error ? '#fef2f2' : '#f0fdf4', border: `1px solid ${result.error ? '#fca5a5' : '#86efac'}`, borderRadius: 8 }}>
          {result.error ? (
            <p style={{ color: '#dc2626', margin: 0 }}>{result.error}</p>
          ) : (
            <>
              <p style={{ color: '#16a34a', fontWeight: 600, margin: '0 0 8px' }}>Agent flow completed</p>
              <div style={{ fontSize: 13 }}>
                <div>Thread ID: <code>{result.thread_id}</code></div>
                <div>Feasible: {result.feasible ? 'Yes' : 'No - procurement needed'}</div>
                <div>Earliest Delivery: {result.earliest_delivery || 'TBD'}</div>
                <div>Pending Approvals: {result.pending_approvals}</div>
                {result.pricing && (
                  <div>Quote Total: ₹{result.pricing.total_price?.toLocaleString()}</div>
                )}
              </div>
              {result.order_number && (
                <div style={{ marginTop: 12 }}>
                  <button
                    onClick={async () => {
                      const d = await portalApi.generateToken(result.order_number);
                      setTrackingLink(d.share_url);
                    }}
                    style={{ fontSize: 12, padding: '6px 14px', background: '#2563eb', color: '#fff', border: 'none', borderRadius: 5, cursor: 'pointer', fontWeight: 600 }}>
                    🔗 Get Customer Tracking Link
                  </button>
                  {trackingLink && (
                    <div style={{ marginTop: 8, padding: '8px 12px', background: '#eff6ff', borderRadius: 6, fontSize: 12 }}>
                      <span style={{ color: '#6b7280' }}>Share with customer: </span>
                      <a href={trackingLink} target="_blank" rel="noreferrer" style={{ color: '#2563eb', fontWeight: 600 }}>{trackingLink}</a>
                      <button onClick={() => navigator.clipboard.writeText(trackingLink)}
                        style={{ marginLeft: 8, fontSize: 11, padding: '2px 8px', background: '#fff', border: '1px solid #bfdbfe', borderRadius: 4, cursor: 'pointer', color: '#2563eb' }}>
                        Copy
                      </button>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
