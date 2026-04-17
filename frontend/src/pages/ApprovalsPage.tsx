import React, { useCallback, useEffect, useState } from 'react';
import { agentsApi } from '../api/client';
import { ApprovalCard } from '../components/ApprovalCard';

export function ApprovalsPage() {
  const [approvals, setApprovals] = useState<any[]>([]);
  const [filter, setFilter] = useState('PENDING');

  const load = useCallback(() => {
    agentsApi.getApprovals(filter).then(setApprovals);
  }, [filter]);

  useEffect(() => { load(); }, [load]);

  return (
    <div style={{ padding: 24 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
        <h2 style={{ margin: 0, fontSize: 20, fontWeight: 700 }}>Approvals</h2>
        <select
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          style={{ padding: '6px 12px', borderRadius: 6, border: '1px solid #d1d5db', fontSize: 13 }}
        >
          <option value="PENDING">Pending</option>
          <option value="APPROVED">Approved</option>
          <option value="REJECTED">Rejected</option>
        </select>
      </div>

      {approvals.length === 0 ? (
        <p style={{ color: '#9ca3af', textAlign: 'center', marginTop: 60 }}>No {filter.toLowerCase()} approvals</p>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(420px, 1fr))', gap: 16 }}>
          {approvals.map((a) => (
            <ApprovalCard key={a.id} approval={a} onAction={load} />
          ))}
        </div>
      )}
    </div>
  );
}
