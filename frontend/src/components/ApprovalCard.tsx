import React, { useState } from 'react';
import { agentsApi } from '../api/client';

interface Approval {
  id: string;
  approval_type: string;
  title: string;
  description: string;
  payload: any;
  requested_by_agent: string;
  created_at: string;
}

const TYPE_COLORS: Record<string, string> = {
  QUOTE_SEND: '#2563eb',
  PO_SEND: '#d97706',
  SALES_COMMIT: '#16a34a',
  EMAIL_SEND: '#7c3aed',
};

export function ApprovalCard({ approval, onAction }: { approval: Approval; onAction: () => void }) {
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const handle = async (status: string) => {
    setLoading(true);
    try {
      await agentsApi.actionApproval(approval.id, { status, review_notes: notes });
      onAction();
    } finally {
      setLoading(false);
    }
  };

  const color = TYPE_COLORS[approval.approval_type] || '#6b7280';

  return (
    <div style={{ border: `1px solid ${color}`, borderRadius: 8, padding: 16, background: '#fff' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div>
          <span style={{ fontSize: 11, background: color, color: '#fff', borderRadius: 4, padding: '2px 6px', fontWeight: 600 }}>
            {approval.approval_type.replace('_', ' ')}
          </span>
          <div style={{ fontWeight: 600, marginTop: 6, fontSize: 14 }}>{approval.title}</div>
          <div style={{ fontSize: 12, color: '#6b7280', marginTop: 2 }}>{approval.description}</div>
        </div>
        <div style={{ fontSize: 11, color: '#9ca3af' }}>{new Date(approval.created_at).toLocaleString()}</div>
      </div>

      {approval.payload?.draft_email && (
        <div style={{ marginTop: 12 }}>
          <button
            onClick={() => setExpanded(!expanded)}
            style={{ fontSize: 12, color: color, background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
          >
            {expanded ? '▲ Hide draft' : '▼ View draft email'}
          </button>
          {expanded && (
            <pre style={{ marginTop: 8, background: '#f9fafb', border: '1px solid #e5e7eb', borderRadius: 6, padding: 12, fontSize: 12, whiteSpace: 'pre-wrap', maxHeight: 300, overflow: 'auto' }}>
              {approval.payload.draft_email}
            </pre>
          )}
        </div>
      )}

      {approval.payload?.pricing && (
        <div style={{ marginTop: 8, fontSize: 12, background: '#f0fdf4', borderRadius: 6, padding: 10 }}>
          <strong>Quote:</strong> ₹{approval.payload.pricing.total_price?.toLocaleString()} total
          · ₹{approval.payload.pricing.unit_price?.toLocaleString()} per unit
          · Qty: {approval.payload.pricing.quantity}
        </div>
      )}

      <textarea
        placeholder="Review notes (optional)"
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        style={{ width: '100%', marginTop: 12, padding: 8, fontSize: 12, borderRadius: 6, border: '1px solid #d1d5db', resize: 'vertical', minHeight: 48, boxSizing: 'border-box' }}
      />

      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
        <button
          onClick={() => handle('APPROVED')}
          disabled={loading}
          style={{ flex: 1, padding: '8px 0', background: '#16a34a', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontWeight: 600, fontSize: 13 }}
        >
          Approve
        </button>
        <button
          onClick={() => handle('REJECTED')}
          disabled={loading}
          style={{ flex: 1, padding: '8px 0', background: '#dc2626', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontWeight: 600, fontSize: 13 }}
        >
          Reject
        </button>
      </div>
    </div>
  );
}
