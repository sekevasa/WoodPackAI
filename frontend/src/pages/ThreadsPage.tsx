import React, { useEffect, useState } from 'react';
import { agentsApi } from '../api/client';
import { AgentThread } from '../components/AgentThread';

export function ThreadsPage() {
  const [threads, setThreads] = useState<any[]>([]);
  const [selected, setSelected] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    agentsApi.getThreads().then(setThreads);
  }, []);

  const selectThread = async (id: string) => {
    setLoading(true);
    const data = await agentsApi.getThread(id);
    setSelected(data);
    setLoading(false);
  };

  return (
    <div style={{ display: 'flex', height: 'calc(100vh - 60px)', overflow: 'hidden' }}>
      {/* Thread list */}
      <div style={{ width: 300, borderRight: '1px solid #e5e7eb', overflowY: 'auto', padding: 16 }}>
        <h2 style={{ margin: '0 0 16px', fontSize: 16, fontWeight: 700 }}>Agent Threads</h2>
        {threads.map((t) => (
          <div
            key={t.id}
            onClick={() => selectThread(t.id)}
            style={{
              padding: '10px 12px',
              borderRadius: 6,
              cursor: 'pointer',
              marginBottom: 4,
              background: selected?.thread?.id === t.id ? '#eff6ff' : '#fff',
              border: `1px solid ${selected?.thread?.id === t.id ? '#bfdbfe' : '#e5e7eb'}`,
            }}
          >
            <div style={{ fontWeight: 600, fontSize: 13 }}>{t.title}</div>
            <div style={{ fontSize: 11, color: '#6b7280', marginTop: 2 }}>
              {t.thread_type} · {t.status}
            </div>
            <div style={{ fontSize: 11, color: '#9ca3af' }}>{new Date(t.created_at).toLocaleDateString()}</div>
          </div>
        ))}
      </div>

      {/* Thread detail */}
      <div style={{ flex: 1, overflowY: 'auto', padding: 24 }}>
        {loading && <p style={{ color: '#6b7280' }}>Loading...</p>}
        {!selected && !loading && (
          <p style={{ color: '#9ca3af', textAlign: 'center', marginTop: 80 }}>Select a thread to view the conversation</p>
        )}
        {selected && !loading && (
          <>
            <div style={{ marginBottom: 20 }}>
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>{selected.thread.title}</h2>
              <span style={{ fontSize: 12, color: '#6b7280' }}>{selected.thread.thread_type} · {selected.thread.status}</span>
            </div>
            <AgentThread messages={selected.messages} />

            {selected.approvals?.length > 0 && (
              <div style={{ marginTop: 24, padding: 16, background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 8 }}>
                <h4 style={{ margin: '0 0 8px', fontSize: 13 }}>Pending Approvals in this thread</h4>
                {selected.approvals.map((a: any) => (
                  <div key={a.id} style={{ fontSize: 12, padding: '4px 0' }}>
                    <strong>{a.title}</strong> — {a.status}
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
