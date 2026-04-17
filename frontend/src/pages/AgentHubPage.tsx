import React, { useEffect, useState, useRef, useCallback } from 'react';
import { agentsApi, knowledgeApi, crmApi, workflowApi } from '../api/client';
import { ApprovalCard } from '../components/ApprovalCard';

// ── Workflow data (mirrors WORKFLOWS.md) ───────────────────────────────────
const WORKFLOW_DATA = [
  // 1. Outbound Sales
  { agent: 'Sales', workflow: 'Outbound Sales — Target Pipeline', step: 1, actor: 'User', action: 'Add lead with company details, contacts, location, current supplier, preferred products', human_gate: '' },
  { agent: 'Sales', workflow: 'Outbound Sales — Target Pipeline', step: 2, actor: 'Agent', action: 'Research lead on internet (Tavily) — build company profile', human_gate: '' },
  { agent: 'Sales', workflow: 'Outbound Sales — Target Pipeline', step: 3, actor: 'Agent', action: 'Compose personalised outbound email: introduce company → offer product → request meeting', human_gate: '' },
  { agent: 'Sales', workflow: 'Outbound Sales — Target Pipeline', step: 4, actor: 'User', action: 'Review and approve draft email', human_gate: 'YES' },
  { agent: 'Sales', workflow: 'Outbound Sales — Target Pipeline', step: 5, actor: 'Agent', action: 'Send email (Gmail) or create WhatsApp draft', human_gate: '' },
  { agent: 'Sales', workflow: 'Outbound Sales — Target Pipeline', step: 6, actor: 'Agent', action: 'Monitor for positive response; notify user', human_gate: '' },
  { agent: 'Sales', workflow: 'Outbound Sales — Target Pipeline', step: 7, actor: 'Agent', action: 'Maintain communication log; schedule follow-ups per lead config', human_gate: '' },
  { agent: 'Sales', workflow: 'Outbound Sales — Target Pipeline', step: 8, actor: 'User', action: 'Mark lead as converted or inactive', human_gate: 'YES' },
  // 2. Inbound Sales
  { agent: 'Sales', workflow: 'Inbound Sales — Customer Enquiry', step: 1, actor: 'System', action: 'Detect if sender is existing customer or new lead', human_gate: '' },
  { agent: 'Sales', workflow: 'Inbound Sales — Customer Enquiry', step: 2, actor: 'Agent', action: 'Parse enquiry — extract product, quantity, dimensions, delivery date', human_gate: '' },
  { agent: 'Sales', workflow: 'Inbound Sales — Customer Enquiry', step: 3, actor: 'Agent', action: 'Run pricing engine — generate quote using BOM + species costs', human_gate: '' },
  { agent: 'Sales', workflow: 'Inbound Sales — Customer Enquiry', step: 4, actor: 'Agent', action: 'Check production feasibility and earliest delivery date', human_gate: '' },
  { agent: 'Sales', workflow: 'Inbound Sales — Customer Enquiry', step: 5, actor: 'Agent', action: 'Compose response email with quote, delivery date, payment terms', human_gate: '' },
  { agent: 'Sales', workflow: 'Inbound Sales — Customer Enquiry', step: 6, actor: 'User', action: 'Review and approve response', human_gate: 'YES' },
  { agent: 'Sales', workflow: 'Inbound Sales — Customer Enquiry', step: 7, actor: 'Agent', action: 'Send email / WhatsApp draft', human_gate: '' },
  { agent: 'Sales', workflow: 'Inbound Sales — Customer Enquiry', step: 8, actor: 'User', action: 'Accept quote: upload PO or create order (with risk-approval option)', human_gate: 'YES' },
  { agent: 'Sales', workflow: 'Inbound Sales — Customer Enquiry', step: 9, actor: 'System', action: 'Convert quote to confirmed Sales Order', human_gate: '' },
  // 3. Lead Research
  { agent: 'Sales', workflow: 'Lead Research (Periodic)', step: 1, actor: 'Agent', action: 'Search internet for company news and packaging needs (Tavily)', human_gate: '' },
  { agent: 'Sales', workflow: 'Lead Research (Periodic)', step: 2, actor: 'Agent', action: 'Append timestamped research note to customer record', human_gate: '' },
  { agent: 'Sales', workflow: 'Lead Research (Periodic)', step: 3, actor: 'Agent', action: 'Refresh company profile summary using all accumulated notes', human_gate: '' },
  { agent: 'Sales', workflow: 'Lead Research (Periodic)', step: 4, actor: 'System', action: 'Update last_researched_at on customer record', human_gate: '' },
  // 4. Production Feasibility
  { agent: 'Production', workflow: 'Production Feasibility & Scheduling', step: 1, actor: 'Agent', action: 'Run 3D cutting stock solver per material in BOM', human_gate: '' },
  { agent: 'Production', workflow: 'Production Feasibility & Scheduling', step: 2, actor: 'Agent', action: 'Identify material shortfalls → raise procurement requests', human_gate: '' },
  { agent: 'Production', workflow: 'Production Feasibility & Scheduling', step: 3, actor: 'Agent', action: 'Schedule all operations respecting machine + worker capacity', human_gate: '' },
  { agent: 'Production', workflow: 'Production Feasibility & Scheduling', step: 4, actor: 'Agent', action: 'Compute earliest delivery date (+ 1 QC buffer day)', human_gate: '' },
  { agent: 'Production', workflow: 'Production Feasibility & Scheduling', step: 5, actor: 'Agent', action: 'Summarise feasibility for Sales Agent', human_gate: '' },
  // 5. Inventory Reorder
  { agent: 'Production', workflow: 'Inventory Reorder & Cutting Stock Planning', step: 1, actor: 'System', action: 'Detect inventory below reorder level', human_gate: '' },
  { agent: 'Production', workflow: 'Inventory Reorder & Cutting Stock Planning', step: 2, actor: 'Agent', action: 'Run cutting stock solver to plan conversions from available stock', human_gate: '' },
  { agent: 'Production', workflow: 'Inventory Reorder & Cutting Stock Planning', step: 3, actor: 'Agent', action: 'Identify what needs to be procured vs. converted', human_gate: '' },
  { agent: 'Production', workflow: 'Inventory Reorder & Cutting Stock Planning', step: 4, actor: 'Agent', action: 'Raise procurement request for shortfalls', human_gate: '' },
  { agent: 'Production', workflow: 'Inventory Reorder & Cutting Stock Planning', step: 5, actor: 'User', action: 'Review and approve procurement plan', human_gate: 'YES' },
  // 6. Purchase Order Generation
  { agent: 'Procurement', workflow: 'Purchase Order Generation', step: 1, actor: 'Agent', action: 'Check existing open POs — can they cover the shortfall?', human_gate: '' },
  { agent: 'Procurement', workflow: 'Purchase Order Generation', step: 2, actor: 'Agent', action: 'Select best supplier (preferred > price > lead time)', human_gate: '' },
  { agent: 'Procurement', workflow: 'Purchase Order Generation', step: 3, actor: 'Agent', action: 'Draft PO email to supplier', human_gate: '' },
  { agent: 'Procurement', workflow: 'Purchase Order Generation', step: 4, actor: 'User', action: 'Review and approve PO email', human_gate: 'YES' },
  { agent: 'Procurement', workflow: 'Purchase Order Generation', step: 5, actor: 'Agent', action: 'Send PO via Gmail or WhatsApp draft', human_gate: '' },
  { agent: 'Procurement', workflow: 'Purchase Order Generation', step: 6, actor: 'Agent', action: 'Track lead time; notify Production Agent of expected arrival', human_gate: '' },
  // 7. Communication Log
  { agent: 'All', workflow: 'Phone / Meeting Log via Agent Hub', step: 1, actor: 'User', action: 'Describe conversation in Agent Hub chat', human_gate: '' },
  { agent: 'All', workflow: 'Phone / Meeting Log via Agent Hub', step: 2, actor: 'Agent', action: 'Detect workflow context (sales, procurement, general)', human_gate: '' },
  { agent: 'All', workflow: 'Phone / Meeting Log via Agent Hub', step: 3, actor: 'Agent', action: 'Ask follow-up questions to fill required fields', human_gate: '' },
  { agent: 'All', workflow: 'Phone / Meeting Log via Agent Hub', step: 4, actor: 'Agent', action: 'Log structured communication record against customer', human_gate: '' },
  { agent: 'All', workflow: 'Phone / Meeting Log via Agent Hub', step: 5, actor: 'Agent', action: 'If follow-up needed: create task/reminder with draft', human_gate: '' },
  { agent: 'All', workflow: 'Phone / Meeting Log via Agent Hub', step: 6, actor: 'User', action: 'Act on task (approve draft, send, or skip)', human_gate: 'YES' },
  // 8. Conversion Order Lifecycle
  { agent: 'Production', workflow: 'Conversion Order Lifecycle', step: 1, actor: 'System', action: 'Create conversion order from holistic cutting plan scenario or manual entry', human_gate: '' },
  { agent: 'Production', workflow: 'Conversion Order Lifecycle', step: 2, actor: 'User', action: 'Review conversion order: input lots, steps, output pieces, waste metrics', human_gate: 'YES' },
  { agent: 'Production', workflow: 'Conversion Order Lifecycle', step: 3, actor: 'User', action: 'Approve order — blocks input inventory, projects BOM output', human_gate: 'YES' },
  { agent: 'Production', workflow: 'Conversion Order Lifecycle', step: 4, actor: 'User', action: 'Execute steps one-by-one: report production loss, adjust output qty', human_gate: 'YES' },
  { agent: 'Production', workflow: 'Conversion Order Lifecycle', step: 5, actor: 'System', action: 'On step complete: move BOM output from projected → available inventory', human_gate: '' },
  { agent: 'Production', workflow: 'Conversion Order Lifecycle', step: 6, actor: 'System', action: 'On all steps complete: deduct input inventory, fulfil customer order dependencies', human_gate: '' },
];

function downloadWorkflowCSV() {
  const headers = ['Agent', 'Workflow', 'Step', 'Actor', 'Action', 'Human Approval Required'];
  const rows = WORKFLOW_DATA.map((r) => [
    r.agent, r.workflow, r.step, r.actor,
    `"${r.action.replace(/"/g, '""')}"`,
    r.human_gate,
  ]);
  const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = 'woodpack_workflows.csv';
  a.click(); URL.revokeObjectURL(url);
}

// ── Styles ─────────────────────────────────────────────────────────────────
const card: React.CSSProperties = {
  background: '#fff', border: '1px solid #e5e7eb', borderRadius: 8, padding: 16,
};
const th: React.CSSProperties = {
  textAlign: 'left', padding: '8px 12px', fontSize: 11, color: '#6b7280',
  fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em',
  background: '#f9fafb', borderBottom: '1px solid #e5e7eb',
};
const td: React.CSSProperties = { padding: '8px 12px', fontSize: 13, borderBottom: '1px solid #f3f4f6' };

const AGENTS = [
  {
    id: 'SALES',
    label: 'Sales Agent',
    color: '#2563eb',
    bg: '#eff6ff',
    border: '#bfdbfe',
    icon: '💼',
    workflows: [
      'Outbound Sales — compose personalised email to lead',
      'Inbound Sales — parse enquiry, run pricing, draft quote',
      'Lead Research — internet research + company profile',
      'Communication Log — log phone/meeting via chat',
      'Follow-up scheduling — per-lead cadence',
    ],
  },
  {
    id: 'PRODUCTION',
    label: 'Production Agent',
    color: '#16a34a',
    bg: '#f0fdf4',
    border: '#bbf7d0',
    icon: '🏭',
    workflows: [
      'Production Feasibility — cutting stock + scheduling',
      'Inventory Reorder — detect shortfalls + plan conversions',
      'Conversion Order Lifecycle — DRAFT → APPROVED → IN_PROGRESS → COMPLETED',
      'Material shortfall → procurement escalation',
      'Earliest delivery date calculation',
    ],
  },
  {
    id: 'PROCUREMENT',
    label: 'Procurement Agent',
    color: '#d97706',
    bg: '#fffbeb',
    border: '#fde68a',
    icon: '📦',
    workflows: [
      'Purchase Order Generation — supplier selection + PO draft',
      'Check existing POs for coverage',
      'Lead time tracking + Production notification',
    ],
  },
];

// ── Chat component ─────────────────────────────────────────────────────────
function AgentChat({ agentId, agentLabel, color }: { agentId: string; agentLabel: string; color: string }) {
  const [messages, setMessages] = useState<{ role: 'human' | 'agent'; text: string; saved?: boolean }[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const send = async () => {
    const msg = input.trim();
    if (!msg || sending) return;
    setInput('');
    setMessages((p) => [...p, { role: 'human', text: msg }]);
    setSending(true);
    try {
      // Route to communication log workflow if message describes a conversation
      const commKeywords = ['spoke', 'called', 'met', 'talked', 'discussed', 'visited', 'whatsapp', 'phone', 'meeting', 'conversation'];
      const isCommLog = agentId === 'SALES' && commKeywords.some((kw) => msg.toLowerCase().includes(kw));

      let reply = '';
      let saved = false;

      if (isCommLog) {
        const history = messages.map((m) => ({ role: m.role === 'human' ? 'user' : 'assistant', content: m.text }));
        const res = await workflowApi.logCommunication({ user_message: msg, conversation_history: history });
        reply = res.reply || 'Logged.';
        saved = res.logged || false;
      } else {
        const res = await knowledgeApi.chat(agentId, msg);
        reply = res.reply;
        saved = res.knowledge_saved;
      }
      setMessages((p) => [...p, { role: 'agent', text: reply, saved }]);
    } catch {
      setMessages((p) => [...p, { role: 'agent', text: 'Error — could not reach agent.' }]);
    } finally {
      setSending(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div style={{ flex: 1, overflowY: 'auto', padding: '12px 0', display: 'flex', flexDirection: 'column', gap: 10 }}>
        {messages.length === 0 && (
          <div style={{ fontSize: 12, color: '#9ca3af', textAlign: 'center', marginTop: 24 }}>
            Chat with {agentLabel} to train it, redirect workflows, or ask questions.
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} style={{ display: 'flex', flexDirection: m.role === 'human' ? 'row-reverse' : 'row', gap: 8, alignItems: 'flex-start' }}>
            <div style={{ width: 28, height: 28, borderRadius: '50%', background: m.role === 'human' ? '#7c3aed' : color, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontSize: 10, fontWeight: 700, flexShrink: 0 }}>
              {m.role === 'human' ? 'ME' : agentLabel.slice(0, 2).toUpperCase()}
            </div>
            <div style={{ maxWidth: '80%' }}>
              <div style={{ background: m.role === 'human' ? '#ede9fe' : '#f3f4f6', borderRadius: 8, padding: '8px 12px', fontSize: 13, lineHeight: 1.5, whiteSpace: 'pre-wrap', border: `1px solid ${m.role === 'human' ? '#c4b5fd' : '#e5e7eb'}` }}>
                {m.text}
              </div>
              {m.saved && (
                <div style={{ fontSize: 10, color: '#16a34a', marginTop: 3 }}>✓ Saved to knowledge base</div>
              )}
            </div>
          </div>
        ))}
        {sending && (
          <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
            <div style={{ width: 28, height: 28, borderRadius: '50%', background: color, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontSize: 10, fontWeight: 700 }}>
              {agentLabel.slice(0, 2).toUpperCase()}
            </div>
            <div style={{ background: '#f3f4f6', borderRadius: 8, padding: '8px 12px', fontSize: 13, color: '#9ca3af' }}>Thinking…</div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>
      <div style={{ display: 'flex', gap: 8, paddingTop: 10, borderTop: '1px solid #e5e7eb' }}>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && send()}
          placeholder={`Message ${agentLabel}…`}
          style={{ flex: 1, padding: '8px 12px', fontSize: 13, border: '1px solid #d1d5db', borderRadius: 6, outline: 'none' }}
        />
        <button onClick={send} disabled={sending || !input.trim()}
          style={{ padding: '8px 16px', background: color, color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 13, fontWeight: 600, opacity: sending || !input.trim() ? 0.5 : 1 }}>
          Send
        </button>
      </div>
    </div>
  );
}

// ── Main page ──────────────────────────────────────────────────────────────
export function AgentHubPage() {
  const [selectedAgent, setSelectedAgent] = useState(AGENTS[0]);
  const [stats, setStats] = useState<Record<string, any>>({});
  const [approvals, setApprovals] = useState<any[]>([]);
  const [threads, setThreads] = useState<any[]>([]);
  const [activeTab, setActiveTab] = useState<'overview' | 'approvals' | 'threads' | 'chat' | 'workflows'>('overview');

  const load = useCallback(async () => {
    const [s, a, t] = await Promise.all([
      knowledgeApi.stats(),
      agentsApi.getApprovals('PENDING'),
      agentsApi.getThreads({ limit: 20 } as any),
    ]);
    setStats(s);
    setApprovals(a);
    setThreads(t);
  }, []);

  useEffect(() => { load(); }, [load]);

  const agentApprovals = approvals.filter((a) => a.requested_by_agent === selectedAgent.id);
  const agentThreads = threads.filter((t) => t.initiating_agent === selectedAgent.id);
  const agentStats = stats[selectedAgent.id] || {};

  const tabStyle = (active: boolean): React.CSSProperties => ({
    padding: '7px 16px', fontSize: 13, fontWeight: active ? 700 : 400,
    color: active ? selectedAgent.color : '#6b7280',
    background: active ? selectedAgent.bg : 'transparent',
    border: 'none', borderBottom: active ? `2px solid ${selectedAgent.color}` : '2px solid transparent',
    cursor: 'pointer',
  });

  return (
    <div style={{ display: 'flex', height: 'calc(100vh - 0px)', overflow: 'hidden' }}>
      {/* Left — agent selector */}
      <div style={{ width: 220, borderRight: '1px solid #e5e7eb', background: '#fff', padding: '20px 12px', flexShrink: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: '#374151', marginBottom: 10, padding: '0 4px' }}>Agent Hub</div>
        <button onClick={downloadWorkflowCSV} style={{ margin: '0 4px 10px', padding: '5px 10px', fontSize: 11, background: '#f0fdf4', color: '#16a34a', border: '1px solid #bbf7d0', borderRadius: 5, cursor: 'pointer', textAlign: 'left' }}>
          ⬇ Download Workflows CSV
        </button>
        {AGENTS.map((ag) => {
          const s = stats[ag.id] || {};
          const isSelected = selectedAgent.id === ag.id;
          return (
            <button key={ag.id} onClick={() => { setSelectedAgent(ag); setActiveTab('overview'); }}
              style={{ textAlign: 'left', padding: '10px 12px', borderRadius: 8, border: `1px solid ${isSelected ? ag.border : '#e5e7eb'}`, background: isSelected ? ag.bg : '#fff', cursor: 'pointer', width: '100%' }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: isSelected ? ag.color : '#374151' }}>{ag.icon} {ag.label}</div>
              <div style={{ fontSize: 11, color: '#6b7280', marginTop: 3 }}>
                {s.pending_approvals > 0 && <span style={{ color: '#dc2626', fontWeight: 600 }}>{s.pending_approvals} pending · </span>}
                {s.total_threads || 0} threads
              </div>
            </button>
          );
        })}
      </div>

      {/* Right — agent detail */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        {/* Agent header */}
        <div style={{ background: '#fff', borderBottom: '1px solid #e5e7eb', padding: '16px 24px', flexShrink: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
            <div style={{ fontSize: 24 }}>{selectedAgent.icon}</div>
            <div>
              <div style={{ fontSize: 17, fontWeight: 700, color: selectedAgent.color }}>{selectedAgent.label}</div>
              <div style={{ fontSize: 12, color: '#6b7280' }}>
                {agentStats.total_threads || 0} threads · {agentStats.pending_approvals || 0} pending approvals · {agentStats.knowledge_entries || 0} knowledge entries
                {agentStats.last_activity && ` · Last active ${new Date(agentStats.last_activity).toLocaleDateString()}`}
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 0, borderBottom: '1px solid #e5e7eb', marginBottom: -1 }}>
            {(['overview', 'approvals', 'threads', 'chat', 'workflows'] as const).map((tab) => (
              <button key={tab} onClick={() => setActiveTab(tab)} style={tabStyle(activeTab === tab)}>
                {tab === 'overview' && 'Overview'}
                {tab === 'approvals' && `Approvals${agentApprovals.length > 0 ? ` (${agentApprovals.length})` : ''}`}
                {tab === 'threads' && 'Threads'}
                {tab === 'chat' && 'Chat / Train'}
                {tab === 'workflows' && 'Workflows'}
              </button>
            ))}
          </div>
        </div>

        {/* Tab content */}
        <div style={{ flex: 1, overflowY: 'auto', padding: 24 }}>

          {activeTab === 'overview' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {/* Stats row */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12 }}>
                {[
                  { label: 'Total Threads', value: agentStats.total_threads || 0 },
                  { label: 'Pending Approvals', value: agentStats.pending_approvals || 0, alert: (agentStats.pending_approvals || 0) > 0 },
                  { label: 'Knowledge Entries', value: agentStats.knowledge_entries || 0 },
                  { label: 'Last Activity', value: agentStats.last_activity ? new Date(agentStats.last_activity).toLocaleDateString() : '—' },
                ].map((s) => (
                  <div key={s.label} style={{ ...card, textAlign: 'center' }}>
                    <div style={{ fontSize: 22, fontWeight: 800, color: s.alert ? '#dc2626' : selectedAgent.color }}>{s.value}</div>
                    <div style={{ fontSize: 11, color: '#6b7280', marginTop: 4 }}>{s.label}</div>
                  </div>
                ))}
              </div>

              {/* Workflows */}
              <div style={card}>
                <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 12 }}>Supported Workflows</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {selectedAgent.workflows.map((w, i) => (
                    <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', background: selectedAgent.bg, borderRadius: 6, border: `1px solid ${selectedAgent.border}` }}>
                      <div style={{ width: 20, height: 20, borderRadius: '50%', background: selectedAgent.color, color: '#fff', fontSize: 10, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{i + 1}</div>
                      <div style={{ fontSize: 13, color: '#374151' }}>{w}</div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Recent threads preview */}
              {agentThreads.length > 0 && (
                <div style={card}>
                  <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 10 }}>Recent Threads</div>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead><tr><th style={th}>Title</th><th style={th}>Type</th><th style={th}>Status</th><th style={th}>Date</th></tr></thead>
                    <tbody>
                      {agentThreads.slice(0, 5).map((t) => (
                        <tr key={t.id}>
                          <td style={{ ...td, fontWeight: 500 }}>{t.title}</td>
                          <td style={{ ...td, color: '#6b7280' }}>{t.thread_type}</td>
                          <td style={td}>
                            <span style={{ fontSize: 11, padding: '2px 7px', borderRadius: 10, background: t.status === 'ACTIVE' ? '#dcfce7' : '#f3f4f6', color: t.status === 'ACTIVE' ? '#16a34a' : '#6b7280', fontWeight: 600 }}>{t.status}</span>
                          </td>
                          <td style={{ ...td, color: '#9ca3af' }}>{new Date(t.created_at).toLocaleDateString()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {activeTab === 'approvals' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {agentApprovals.length === 0 ? (
                <div style={{ ...card, color: '#9ca3af', fontSize: 13, textAlign: 'center', padding: 32 }}>No pending approvals for {selectedAgent.label}.</div>
              ) : (
                agentApprovals.map((a) => (
                  <ApprovalCard key={a.id} approval={a} onAction={load} />
                ))
              )}
            </div>
          )}

          {activeTab === 'threads' && (
            <div style={card}>
              {agentThreads.length === 0 ? (
                <div style={{ color: '#9ca3af', fontSize: 13, textAlign: 'center', padding: 24 }}>No threads yet.</div>
              ) : (
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead><tr><th style={th}>Title</th><th style={th}>Type</th><th style={th}>Status</th><th style={th}>Date</th></tr></thead>
                  <tbody>
                    {agentThreads.map((t) => (
                      <tr key={t.id}>
                        <td style={{ ...td, fontWeight: 500 }}>{t.title}</td>
                        <td style={{ ...td, color: '#6b7280' }}>{t.thread_type}</td>
                        <td style={td}>
                          <span style={{ fontSize: 11, padding: '2px 7px', borderRadius: 10, background: t.status === 'ACTIVE' ? '#dcfce7' : '#f3f4f6', color: t.status === 'ACTIVE' ? '#16a34a' : '#6b7280', fontWeight: 600 }}>{t.status}</span>
                        </td>
                        <td style={{ ...td, color: '#9ca3af' }}>{new Date(t.created_at).toLocaleDateString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {activeTab === 'chat' && (
            <div style={{ ...card, height: 'calc(100vh - 260px)', display: 'flex', flexDirection: 'column' }}>
              <div style={{ fontSize: 12, color: '#6b7280', marginBottom: 12 }}>
                Chat with {selectedAgent.label} to train it or redirect its behavior. Directives (e.g. "always prefer...", "remember that...") are automatically saved to the knowledge base.
              </div>
              <AgentChat agentId={selectedAgent.id} agentLabel={selectedAgent.label} color={selectedAgent.color} />
            </div>
          )}

          {activeTab === 'workflows' && (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <div style={{ fontSize: 13, color: '#6b7280' }}>All workflows for {selectedAgent.label}. Download as CSV to open in Excel or Google Sheets.</div>
                <button onClick={downloadWorkflowCSV} style={{ padding: '6px 14px', fontSize: 12, background: '#f0fdf4', color: '#16a34a', border: '1px solid #bbf7d0', borderRadius: 6, cursor: 'pointer', fontWeight: 600 }}>
                  ⬇ Download All Workflows CSV
                </button>
              </div>
              {(() => {
                const agentWorkflows = WORKFLOW_DATA.filter(
                  (w) => w.agent === selectedAgent.id.charAt(0) + selectedAgent.id.slice(1).toLowerCase() || w.agent === 'All'
                );
                const grouped = agentWorkflows.reduce((acc: Record<string, typeof WORKFLOW_DATA>, row) => {
                  if (!acc[row.workflow]) acc[row.workflow] = [];
                  acc[row.workflow].push(row);
                  return acc;
                }, {});
                return Object.entries(grouped).map(([wfName, steps]) => (
                  <div key={wfName} style={{ ...card, marginBottom: 16 }}>
                    <div style={{ fontSize: 13, fontWeight: 700, color: selectedAgent.color, marginBottom: 10 }}>{wfName}</div>
                    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                      <thead>
                        <tr>
                          <th style={{ ...th, width: 40 }}>#</th>
                          <th style={th}>Actor</th>
                          <th style={th}>Action</th>
                          <th style={{ ...th, width: 80 }}>Human Gate</th>
                        </tr>
                      </thead>
                      <tbody>
                        {steps.map((s) => (
                          <tr key={s.step} style={{ background: s.human_gate ? '#fffbeb' : 'transparent' }}>
                            <td style={{ ...td, color: '#9ca3af', fontSize: 12 }}>{s.step}</td>
                            <td style={{ ...td, fontSize: 12, fontWeight: 600, color: s.actor === 'User' ? '#7c3aed' : s.actor === 'Agent' ? selectedAgent.color : '#6b7280' }}>{s.actor}</td>
                            <td style={{ ...td, fontSize: 13 }}>{s.action}</td>
                            <td style={{ ...td, textAlign: 'center' }}>{s.human_gate && <span style={{ fontSize: 11, background: '#fef9c3', color: '#92400e', border: '1px solid #fde68a', borderRadius: 10, padding: '2px 8px', fontWeight: 600 }}>✅ Required</span>}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ));
              })()}
            </div>
          )}

        </div>
      </div>
    </div>
  );
}
