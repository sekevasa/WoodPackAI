import React from 'react';

interface Message {
  id: string;
  sender: string;
  message_type: string;
  content: string;
  created_at: string;
}

const SENDER_COLORS: Record<string, string> = {
  SALES: '#2563eb',
  PRODUCTION: '#16a34a',
  PROCUREMENT: '#d97706',
  HUMAN: '#7c3aed',
  SYSTEM: '#6b7280',
};

const SENDER_LABELS: Record<string, string> = {
  SALES: 'Sales Agent',
  PRODUCTION: 'Production Agent',
  PROCUREMENT: 'Procurement Agent',
  HUMAN: 'Human',
  SYSTEM: 'System',
};

export function AgentThread({ messages }: { messages: Message[] }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {messages.map((msg) => {
        const color = SENDER_COLORS[msg.sender] || '#6b7280';
        const label = SENDER_LABELS[msg.sender] || msg.sender;
        const isHuman = msg.sender === 'HUMAN';
        return (
          <div
            key={msg.id}
            style={{
              display: 'flex',
              flexDirection: isHuman ? 'row-reverse' : 'row',
              gap: 8,
              alignItems: 'flex-start',
            }}
          >
            <div
              style={{
                width: 32,
                height: 32,
                borderRadius: '50%',
                background: color,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#fff',
                fontSize: 11,
                fontWeight: 700,
                flexShrink: 0,
              }}
            >
              {label.slice(0, 2).toUpperCase()}
            </div>
            <div style={{ maxWidth: '75%' }}>
              <div style={{ fontSize: 11, color, fontWeight: 600, marginBottom: 2 }}>
                {label} · {new Date(msg.created_at).toLocaleTimeString()}
              </div>
              <div
                style={{
                  background: isHuman ? '#ede9fe' : '#f3f4f6',
                  borderRadius: 8,
                  padding: '8px 12px',
                  fontSize: 13,
                  lineHeight: 1.5,
                  whiteSpace: 'pre-wrap',
                  border: `1px solid ${isHuman ? '#c4b5fd' : '#e5e7eb'}`,
                }}
              >
                {msg.content}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
