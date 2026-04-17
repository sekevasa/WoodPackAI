/**
 * Public customer-facing order tracking page.
 * Route: /track/:orderNumber?token=xxx
 * No login required.
 */
import React, { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import client from '../api/client';

const STATUS_COLORS: Record<string, string> = {
  completed: '#16a34a',
  current: '#2563eb',
  upcoming: '#d1d5db',
  cancelled: '#dc2626',
};

const JOB_STATUS_COLORS: Record<string, string> = {
  PLANNED: '#6b7280',
  MATERIAL_READY: '#d97706',
  IN_PROGRESS: '#2563eb',
  SEASONING: '#f59e0b',
  COMPLETED: '#16a34a',
  ON_HOLD: '#dc2626',
};

function ProgressBar({ pct }: { pct: number }) {
  return (
    <div style={{ background: '#e5e7eb', borderRadius: 4, height: 8, overflow: 'hidden', width: '100%' }}>
      <div style={{ width: `${pct}%`, height: '100%', background: '#2563eb', borderRadius: 4, transition: 'width 0.4s' }} />
    </div>
  );
}

export function TrackOrderPage() {
  const { orderNumber } = useParams<{ orderNumber: string }>();
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';

  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!orderNumber || !token) {
      setError('Invalid tracking link.');
      setLoading(false);
      return;
    }
    client
      .get(`/portal/order/${orderNumber}`, { params: { token } })
      .then((r) => setData(r.data))
      .catch((e) => setError(e.response?.data?.detail || 'Order not found or invalid token.'))
      .finally(() => setLoading(false));
  }, [orderNumber, token]);

  if (loading) {
    return (
      <div style={pageStyle}>
        <Header />
        <p style={{ color: '#6b7280', textAlign: 'center', marginTop: 60 }}>Loading your order...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div style={pageStyle}>
        <Header />
        <div style={{ maxWidth: 480, margin: '60px auto', background: '#fef2f2', border: '1px solid #fca5a5', borderRadius: 10, padding: 24, textAlign: 'center' }}>
          <div style={{ fontSize: 32, marginBottom: 12 }}>⚠</div>
          <div style={{ color: '#dc2626', fontWeight: 600, fontSize: 15 }}>{error}</div>
          <p style={{ color: '#6b7280', fontSize: 13, marginTop: 8 }}>
            Please check your tracking link or contact us for assistance.
          </p>
        </div>
      </div>
    );
  }

  const daysLeft = data.days_to_delivery;
  const daysColor = daysLeft == null ? '#6b7280' : daysLeft < 0 ? '#dc2626' : daysLeft <= 3 ? '#d97706' : '#16a34a';

  return (
    <div style={pageStyle}>
      <Header />

      <div style={{ maxWidth: 720, margin: '0 auto', padding: '24px 16px' }}>
        {/* Order header */}
        <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 12, padding: 24, marginBottom: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
            <div>
              <div style={{ fontSize: 12, color: '#6b7280', marginBottom: 4 }}>Order Reference</div>
              <div style={{ fontSize: 22, fontWeight: 800, color: '#111' }}>{data.order_number}</div>
              <div style={{ fontSize: 13, color: '#6b7280', marginTop: 2 }}>{data.customer_name}</div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <span style={{
                display: 'inline-block', padding: '6px 14px', borderRadius: 20, fontSize: 13, fontWeight: 700,
                background: data.status === 'DELIVERED' ? '#dcfce7' : data.status === 'IN_PRODUCTION' ? '#dbeafe' : '#f3f4f6',
                color: data.status === 'DELIVERED' ? '#16a34a' : data.status === 'IN_PRODUCTION' ? '#2563eb' : '#374151',
              }}>
                {data.status_label}
              </span>
              {daysLeft != null && (
                <div style={{ fontSize: 12, color: daysColor, fontWeight: 600, marginTop: 6 }}>
                  {daysLeft < 0 ? `${Math.abs(daysLeft)} days overdue` : daysLeft === 0 ? 'Due today' : `${daysLeft} days to delivery`}
                </div>
              )}
            </div>
          </div>

          {/* Delivery date */}
          {data.delivery_date && (
            <div style={{ marginTop: 16, padding: '10px 14px', background: '#f9fafb', borderRadius: 8, fontSize: 13 }}>
              <span style={{ color: '#6b7280' }}>
                {data.dates.committed_delivery ? 'Committed delivery: ' : 'Projected delivery: '}
              </span>
              <span style={{ fontWeight: 700, color: '#111' }}>{data.delivery_date}</span>
            </div>
          )}
        </div>

        {/* Timeline */}
        <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 12, padding: 24, marginBottom: 20 }}>
          <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 20 }}>Order Progress</div>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 0 }}>
            {data.timeline.map((step: any, i: number) => {
              const isLast = i === data.timeline.length - 1;
              const color = STATUS_COLORS[step.state] || '#d1d5db';
              return (
                <div key={step.status} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                  <div style={{ display: 'flex', alignItems: 'center', width: '100%' }}>
                    {i > 0 && (
                      <div style={{ flex: 1, height: 3, background: step.state === 'completed' || step.state === 'current' ? '#2563eb' : '#e5e7eb' }} />
                    )}
                    <div style={{
                      width: 28, height: 28, borderRadius: '50%', flexShrink: 0,
                      background: step.state === 'completed' ? '#2563eb' : step.state === 'current' ? '#fff' : '#f3f4f6',
                      border: `3px solid ${step.state === 'upcoming' ? '#e5e7eb' : '#2563eb'}`,
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      fontSize: 13, color: step.state === 'completed' ? '#fff' : '#2563eb',
                    }}>
                      {step.state === 'completed' ? '✓' : step.state === 'current' ? '●' : ''}
                    </div>
                    {!isLast && (
                      <div style={{ flex: 1, height: 3, background: step.state === 'completed' ? '#2563eb' : '#e5e7eb' }} />
                    )}
                  </div>
                  <div style={{ fontSize: 10, color: step.state === 'upcoming' ? '#9ca3af' : '#374151', textAlign: 'center', marginTop: 6, fontWeight: step.state === 'current' ? 700 : 400, maxWidth: 80 }}>
                    {step.label}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Production jobs */}
        {data.production.length > 0 && (
          <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 12, padding: 24, marginBottom: 20 }}>
            <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 16 }}>Production Status</div>
            {data.production.map((job: any) => (
              <div key={job.job_number} style={{ marginBottom: 16, padding: 14, background: '#f9fafb', borderRadius: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <div>
                    <span style={{ fontWeight: 600, fontSize: 13 }}>{job.job_number}</span>
                    <span style={{ fontSize: 12, color: '#6b7280', marginLeft: 8 }}>Qty: {job.quantity}</span>
                  </div>
                  <span style={{
                    fontSize: 11, padding: '3px 8px', borderRadius: 10, fontWeight: 600,
                    background: (JOB_STATUS_COLORS[job.status] || '#6b7280') + '22',
                    color: JOB_STATUS_COLORS[job.status] || '#6b7280',
                  }}>
                    {job.status.replace('_', ' ')}
                  </span>
                </div>
                <ProgressBar pct={job.progress_pct} />
                <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6, fontSize: 11, color: '#6b7280' }}>
                  <span>{job.progress_pct}% complete</span>
                  {job.current_step && <span>Current: {job.current_step}</span>}
                  {job.planned_end && <span>Est. end: {job.planned_end}</span>}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Key dates */}
        <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 12, padding: 24 }}>
          <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 14 }}>Key Dates</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            {[
              ['Inquiry Date', data.dates.inquiry_date],
              ['Quote Date', data.dates.quoted_date],
              ['Requested Delivery', data.dates.requested_delivery],
              ['Committed Delivery', data.dates.committed_delivery],
              ['Projected Delivery', data.dates.projected_delivery],
              ['Actual Delivery', data.dates.actual_delivery],
            ].filter(([, v]) => v).map(([label, value]) => (
              <div key={label as string} style={{ padding: '8px 12px', background: '#f9fafb', borderRadius: 6 }}>
                <div style={{ fontSize: 11, color: '#9ca3af' }}>{label}</div>
                <div style={{ fontSize: 13, fontWeight: 600, color: '#111', marginTop: 2 }}>{value}</div>
              </div>
            ))}
          </div>
        </div>

        <div style={{ textAlign: 'center', marginTop: 24, fontSize: 12, color: '#9ca3af' }}>
          For queries, contact your WoodPack representative.
        </div>
      </div>
    </div>
  );
}

function Header() {
  return (
    <div style={{ background: '#fff', borderBottom: '1px solid #e5e7eb', padding: '14px 24px', display: 'flex', alignItems: 'center', gap: 10 }}>
      <span style={{ fontSize: 20 }}>🪵</span>
      <span style={{ fontWeight: 800, fontSize: 16, color: '#111' }}>WoodPack</span>
      <span style={{ fontSize: 13, color: '#6b7280', marginLeft: 4 }}>Order Tracking</span>
    </div>
  );
}

const pageStyle: React.CSSProperties = {
  minHeight: '100vh',
  background: '#f9fafb',
  fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
};
