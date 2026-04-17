import React, { useCallback, useEffect, useState } from 'react';
import { agentsApi } from '../api/client';

const AGENTS = ['SALES', 'PROCUREMENT', 'PRODUCTION'];

export function EmailsPage() {
  const [agent, setAgent] = useState('SALES');
  const [emails, setEmails] = useState<any[]>([]);
  const [drafts, setDrafts] = useState<any[]>([]);
  const [selected, setSelected] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<'inbox' | 'drafts'>('inbox');

  const loadEmails = useCallback(async () => {
    setLoading(true);
    try {
      const data = await agentsApi.getEmails(agent);
      setEmails(data.emails || []);
    } catch (e: any) {
      if (e.response?.status === 401) setEmails([]);
    } finally {
      setLoading(false);
    }
  }, [agent]);

  const loadDrafts = useCallback(async () => {
    const data = await agentsApi.getDrafts(agent);
    setDrafts(data);
  }, [agent]);

  useEffect(() => {
    if (tab === 'inbox') loadEmails();
    else loadDrafts();
  }, [tab, loadEmails, loadDrafts]);

  const pushToGmail = async (draftId: string) => {
    await agentsApi.pushDraftToGmail(draftId);
    loadDrafts();
  };

  return (
    <div style={{ display: 'flex', height: 'calc(100vh - 60px)', overflow: 'hidden' }}>
      {/* Sidebar */}
      <div style={{ width: 280, borderRight: '1px solid #e5e7eb', padding: 16, overflowY: 'auto' }}>
        <h2 style={{ margin: '0 0 16px', fontSize: 16, fontWeight: 700 }}>Emails</h2>

        <div style={{ marginBottom: 12 }}>
          {AGENTS.map((a) => (
            <button
              key={a}
              onClick={() => { setAgent(a); setSelected(null); }}
              style={{
                display: 'block', width: '100%', textAlign: 'left', padding: '8px 12px',
                marginBottom: 4, borderRadius: 6, border: 'none', cursor: 'pointer',
                background: agent === a ? '#eff6ff' : 'transparent',
                fontWeight: agent === a ? 700 : 400, fontSize: 13,
              }}
            >
              {a} Agent
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 4, marginBottom: 12 }}>
          {(['inbox', 'drafts'] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              style={{
                flex: 1, padding: '6px 0', borderRadius: 6, border: '1px solid #e5e7eb',
                cursor: 'pointer', fontSize: 12, fontWeight: tab === t ? 700 : 400,
                background: tab === t ? '#1d4ed8' : '#fff', color: tab === t ? '#fff' : '#374151',
              }}
            >
              {t.charAt(0).toUpperCase() + t.slice(1)}
            </button>
          ))}
        </div>

        {loading && <p style={{ fontSize: 12, color: '#9ca3af' }}>Loading...</p>}

        {tab === 'inbox' && emails.map((e) => (
          <div
            key={e.id}
            onClick={() => setSelected(e)}
            style={{
              padding: '8px 10px', borderRadius: 6, cursor: 'pointer', marginBottom: 4,
              background: selected?.id === e.id ? '#eff6ff' : '#fff',
              border: `1px solid ${selected?.id === e.id ? '#bfdbfe' : '#e5e7eb'}`,
            }}
          >
            <div style={{ fontWeight: 600, fontSize: 12 }}>{e.from?.split('<')[0]}</div>
            <div style={{ fontSize: 12, color: '#374151' }}>{e.subject}</div>
            <div style={{ fontSize: 11, color: '#9ca3af' }}>{e.date}</div>
          </div>
        ))}

        {tab === 'drafts' && drafts.map((d) => (
          <div
            key={d.id}
            onClick={() => setSelected(d)}
            style={{
              padding: '8px 10px', borderRadius: 6, cursor: 'pointer', marginBottom: 4,
              background: selected?.id === d.id ? '#fefce8' : '#fff',
              border: `1px solid ${selected?.id === d.id ? '#fde68a' : '#e5e7eb'}`,
            }}
          >
            <div style={{ fontSize: 12, fontWeight: 600 }}>To: {d.to_email}</div>
            <div style={{ fontSize: 12, color: '#374151' }}>{d.subject}</div>
            <span style={{ fontSize: 11, color: d.status === 'APPROVED' ? '#16a34a' : '#d97706' }}>{d.status}</span>
          </div>
        ))}
      </div>

      {/* Detail */}
      <div style={{ flex: 1, padding: 24, overflowY: 'auto' }}>
        {!selected && (
          <p style={{ color: '#9ca3af', textAlign: 'center', marginTop: 80 }}>Select an email to view</p>
        )}
        {selected && tab === 'inbox' && (
          <>
            <h3 style={{ margin: '0 0 8px' }}>{selected.subject}</h3>
            <div style={{ fontSize: 12, color: '#6b7280', marginBottom: 16 }}>
              From: {selected.from} · {selected.date}
            </div>
            <pre style={{ whiteSpace: 'pre-wrap', fontSize: 13, lineHeight: 1.6 }}>{selected.body}</pre>
          </>
        )}
        {selected && tab === 'drafts' && (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
              <div>
                <h3 style={{ margin: '0 0 4px' }}>{selected.subject}</h3>
                <div style={{ fontSize: 12, color: '#6b7280' }}>To: {selected.to_email}</div>
              </div>
              {selected.status === 'APPROVED' && !selected.gmail_draft_id && (
                <button
                  onClick={() => pushToGmail(selected.id)}
                  style={{ padding: '8px 16px', background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 13 }}
                >
                  Push to Gmail Drafts
                </button>
              )}
            </div>
            <pre style={{ whiteSpace: 'pre-wrap', fontSize: 13, lineHeight: 1.6, background: '#f9fafb', padding: 16, borderRadius: 8 }}>
              {selected.body}
            </pre>
          </>
        )}
      </div>
    </div>
  );
}
