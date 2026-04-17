import React, { useEffect, useState, useCallback } from 'react';
import { analyticsApi } from '../api/client';

// ── Types ──────────────────────────────────────────────────────────────────

interface WeekPoint { week_start: string; consumption_cft: number; }
interface ProjPoint { week_start: string; projected_cft: number; lower_cft: number; upper_cft: number; }

interface MaterialForecast {
  material: string;
  unit: string;
  qty_free: number;
  qty_in_seasoning: number;
  avg_weekly_consumption: number;
  trend: string;
  trend_slope_per_week: number;
  data_points: number;
  predicted_depletion_date: string | null;
  depletion_date_optimistic: string | null;
  depletion_date_pessimistic: string | null;
  weeks_of_stock: number | null;
  confidence: string;
  weekly_series: WeekPoint[];
  projected_series: ProjPoint[];
}

interface OperationInsight {
  bom_operation_id: string;
  operation_name: string;
  operation_type: string;
  bom_id: string;
  sample_count: number;
  total_planned_hours: number;
  total_actual_hours: number;
  efficiency_ratio: number;
  avg_planned_per_unit: number;
  avg_actual_per_unit: number;
  current_time_per_unit: number;
  recommended_time_per_unit: number;
  change_pct: number;
  confidence: string;
  insight: string;
}

interface CalibrationReport {
  generated_at: string;
  lookback_days: number;
  total_steps_analysed: number;
  summary: {
    total_operations_analysed: number;
    operations_needing_update: number;
    avg_efficiency_ratio: number | null;
    operations_slower_than_planned: number;
    operations_faster_than_planned: number;
  };
  insights: OperationInsight[];
}

// ── Helpers ────────────────────────────────────────────────────────────────

const CONF_COLOR: Record<string, string> = {
  HIGH: '#16a34a', MEDIUM: '#d97706', LOW: '#dc2626', NO_DATA: '#9ca3af',
};

const TREND_ICON: Record<string, string> = {
  ACCELERATING: '↑', STABLE: '→', DECELERATING: '↓', NO_DEMAND: '—',
};

const TREND_COLOR: Record<string, string> = {
  ACCELERATING: '#dc2626', STABLE: '#6b7280', DECELERATING: '#16a34a', NO_DEMAND: '#9ca3af',
};

function depletionUrgency(weeks: number | null): { bg: string; color: string; label: string } {
  if (weeks === null) return { bg: '#f3f4f6', color: '#9ca3af', label: 'No demand data' };
  if (weeks <= 4) return { bg: '#fef2f2', color: '#dc2626', label: `${weeks.toFixed(1)}w — CRITICAL` };
  if (weeks <= 8) return { bg: '#fff7ed', color: '#d97706', label: `${weeks.toFixed(1)}w — LOW` };
  if (weeks <= 16) return { bg: '#fefce8', color: '#ca8a04', label: `${weeks.toFixed(1)}w — ADEQUATE` };
  return { bg: '#f0fdf4', color: '#16a34a', label: `${weeks.toFixed(1)}w — HEALTHY` };
}

// ── Tiny sparkline (SVG) ───────────────────────────────────────────────────

function Sparkline({ series, proj }: { series: WeekPoint[]; proj: ProjPoint[] }) {
  const all = [
    ...series.map((p) => p.consumption_cft),
    ...proj.map((p) => p.upper_cft),
  ];
  if (!all.length) return <span style={{ color: '#9ca3af', fontSize: 11 }}>no data</span>;

  const W = 220, H = 48;
  const maxY = Math.max(...all, 0.01);
  const totalPts = series.length + proj.length;
  const xStep = W / Math.max(totalPts - 1, 1);

  const toSvgY = (v: number) => H - (v / maxY) * (H - 4) - 2;

  // Historic line
  const histPts = series.map((p, i) => `${i * xStep},${toSvgY(p.consumption_cft)}`).join(' ');
  const projOffset = series.length;

  // Confidence band polygon
  const bandTop = proj.map((p, i) => `${(projOffset + i) * xStep},${toSvgY(p.upper_cft)}`).join(' ');
  const bandBot = [...proj].reverse().map((p, i) => `${(projOffset + proj.length - 1 - i) * xStep},${toSvgY(p.lower_cft)}`).join(' ');

  // Projected centre line
  const projPts = proj.map((p, i) => `${(projOffset + i) * xStep},${toSvgY(p.projected_cft)}`).join(' ');

  return (
    <svg width={W} height={H} style={{ overflow: 'visible' }}>
      {/* Confidence band */}
      {proj.length > 0 && (
        <polygon points={`${bandTop} ${bandBot}`} fill="#3b82f6" fillOpacity={0.12} />
      )}
      {/* Historic */}
      {series.length > 1 && (
        <polyline points={histPts} fill="none" stroke="#374151" strokeWidth={1.5} />
      )}
      {/* Projected */}
      {proj.length > 1 && (
        <polyline points={projPts} fill="none" stroke="#3b82f6" strokeWidth={1.5} strokeDasharray="4 2" />
      )}
    </svg>
  );
}

// ── Inventory Forecast Tab ─────────────────────────────────────────────────

function ForecastTab({ data }: { data: { materials: MaterialForecast[] } | null }) {
  const [expanded, setExpanded] = useState<string | null>(null);

  if (!data) return <p style={{ color: '#9ca3af', fontSize: 13 }}>Loading...</p>;
  if (!data.materials.length) return <p style={{ color: '#9ca3af', fontSize: 13 }}>No inventory data.</p>;

  return (
    <div>
      {/* Summary cards */}
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 20 }}>
        {(['CRITICAL', 'LOW', 'ADEQUATE', 'HEALTHY', 'NO_DATA'] as const).map((level) => {
          const count = data.materials.filter((m) => {
            const w = m.weeks_of_stock;
            if (level === 'NO_DATA') return w === null;
            if (level === 'CRITICAL') return w !== null && w <= 4;
            if (level === 'LOW') return w !== null && w > 4 && w <= 8;
            if (level === 'ADEQUATE') return w !== null && w > 8 && w <= 16;
            return w !== null && w > 16;
          }).length;
          if (!count) return null;
          const colors = { CRITICAL: '#fef2f2', LOW: '#fff7ed', ADEQUATE: '#fefce8', HEALTHY: '#f0fdf4', NO_DATA: '#f3f4f6' };
          const textColors = { CRITICAL: '#dc2626', LOW: '#d97706', ADEQUATE: '#ca8a04', HEALTHY: '#16a34a', NO_DATA: '#9ca3af' };
          return (
            <div key={level} style={{ background: colors[level], border: `1px solid ${textColors[level]}44`, borderRadius: 8, padding: '10px 16px', minWidth: 100 }}>
              <div style={{ fontSize: 22, fontWeight: 700, color: textColors[level] }}>{count}</div>
              <div style={{ fontSize: 11, color: textColors[level] }}>{level}</div>
            </div>
          );
        })}
      </div>

      {/* Material rows */}
      {data.materials.map((m) => {
        const urg = depletionUrgency(m.weeks_of_stock);
        const isOpen = expanded === m.material;
        return (
          <div key={m.material} style={{ background: '#fff', border: `1px solid ${urg.color}33`, borderRadius: 8, marginBottom: 10, overflow: 'hidden' }}>
            <div
              style={{ display: 'flex', alignItems: 'center', gap: 16, padding: '12px 16px', cursor: 'pointer' }}
              onClick={() => setExpanded(isOpen ? null : m.material)}
            >
              {/* Material name */}
              <div style={{ flex: '0 0 180px' }}>
                <div style={{ fontWeight: 700, fontSize: 13 }}>{m.material}</div>
                <div style={{ fontSize: 11, color: '#6b7280' }}>{m.qty_free} {m.unit} free{m.qty_in_seasoning > 0 ? ` · ${m.qty_in_seasoning} seasoning` : ''}</div>
              </div>

              {/* Depletion badge */}
              <div style={{ flex: '0 0 160px', background: urg.bg, borderRadius: 6, padding: '4px 10px', textAlign: 'center' }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: urg.color }}>{urg.label}</div>
                {m.predicted_depletion_date && (
                  <div style={{ fontSize: 10, color: urg.color }}>~{m.predicted_depletion_date}</div>
                )}
              </div>

              {/* Trend */}
              <div style={{ flex: '0 0 100px', textAlign: 'center' }}>
                <span style={{ fontSize: 18, color: TREND_COLOR[m.trend] }}>{TREND_ICON[m.trend]}</span>
                <div style={{ fontSize: 10, color: TREND_COLOR[m.trend] }}>{m.trend}</div>
              </div>

              {/* Weekly avg */}
              <div style={{ flex: '0 0 120px', fontSize: 12, color: '#374151' }}>
                <div style={{ fontWeight: 600 }}>{m.avg_weekly_consumption.toFixed(2)} {m.unit}/wk</div>
                <div style={{ color: '#9ca3af' }}>{m.data_points} data pts</div>
              </div>

              {/* Confidence */}
              <div style={{ flex: '0 0 70px', fontSize: 11, fontWeight: 600, color: CONF_COLOR[m.confidence] }}>
                {m.confidence}
              </div>

              {/* Sparkline */}
              <div style={{ flex: 1 }}>
                <Sparkline series={m.weekly_series} proj={m.projected_series} />
              </div>

              <span style={{ fontSize: 14, color: '#9ca3af' }}>{isOpen ? '▾' : '▸'}</span>
            </div>

            {/* Expanded detail */}
            {isOpen && (
              <div style={{ padding: '0 16px 16px', borderTop: '1px solid #f3f4f6' }}>
                <div style={{ display: 'flex', gap: 24, marginTop: 12, fontSize: 12 }}>
                  <div>
                    <div style={{ color: '#6b7280', marginBottom: 2 }}>Optimistic depletion</div>
                    <div style={{ fontWeight: 600, color: '#16a34a' }}>{m.depletion_date_optimistic || '—'}</div>
                  </div>
                  <div>
                    <div style={{ color: '#6b7280', marginBottom: 2 }}>Base case</div>
                    <div style={{ fontWeight: 600 }}>{m.predicted_depletion_date || 'No depletion predicted'}</div>
                  </div>
                  <div>
                    <div style={{ color: '#6b7280', marginBottom: 2 }}>Pessimistic depletion</div>
                    <div style={{ fontWeight: 600, color: '#dc2626' }}>{m.depletion_date_pessimistic || '—'}</div>
                  </div>
                  <div>
                    <div style={{ color: '#6b7280', marginBottom: 2 }}>Trend slope</div>
                    <div style={{ fontWeight: 600 }}>
                      {m.trend_slope_per_week > 0 ? '+' : ''}{m.trend_slope_per_week.toFixed(4)} {m.unit}/wk²
                    </div>
                  </div>
                </div>

                {/* Projected table */}
                {m.projected_series.length > 0 && (
                  <div style={{ marginTop: 12 }}>
                    <div style={{ fontSize: 11, color: '#6b7280', marginBottom: 6 }}>12-week projection</div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {m.projected_series.map((p, i) => (
                        <div key={i} style={{ fontSize: 10, background: '#f9fafb', border: '1px solid #e5e7eb', borderRadius: 4, padding: '3px 7px', textAlign: 'center' }}>
                          <div style={{ color: '#9ca3af' }}>Wk {i + 1}</div>
                          <div style={{ fontWeight: 600 }}>{p.projected_cft.toFixed(1)}</div>
                          <div style={{ color: '#9ca3af' }}>{p.lower_cft.toFixed(1)}–{p.upper_cft.toFixed(1)}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ── Capacity Calibration Tab ───────────────────────────────────────────────

function CalibrationTab({ data, onApplied }: { data: CalibrationReport | null; onApplied: () => void }) {
  // Per-insight approval state: null = pending, number = approved value (editable)
  const [approvals, setApprovals] = useState<Record<string, number | null>>({});
  const [applying, setApplying] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState('');

  if (!data) return <p style={{ color: '#9ca3af', fontSize: 13 }}>Loading...</p>;

  const insights = data.insights.filter((i) => Math.abs(i.change_pct) >= 3);
  const stable = data.insights.filter((i) => Math.abs(i.change_pct) < 3);

  const toggleApproval = (id: string, recommended: number) => {
    setApprovals((prev) => {
      if (id in prev) {
        const next = { ...prev };
        delete next[id];
        return next;
      }
      return { ...prev, [id]: recommended };
    });
  };

  const approvedCount = Object.keys(approvals).length;

  const handleApply = async () => {
    if (!approvedCount) return;
    setApplying(true);
    setError('');
    try {
      const payload = Object.entries(approvals).map(([bom_operation_id, approved_time_per_unit]) => ({
        bom_operation_id,
        approved_time_per_unit: approved_time_per_unit!,
      }));
      const res = await analyticsApi.applyCalibration(payload);
      setResult(res);
      setApprovals({});
      onApplied();
    } catch (e: any) {
      setError(e?.response?.data?.detail || 'Failed to apply');
    } finally {
      setApplying(false);
    }
  };

  return (
    <div>
      {/* Summary */}
      <div style={{ display: 'flex', gap: 16, marginBottom: 20, flexWrap: 'wrap' }}>
        {[
          { label: 'Steps analysed', value: data.total_steps_analysed, color: '#374151' },
          { label: 'Ops needing update', value: data.summary.operations_needing_update, color: '#d97706' },
          { label: 'Slower than plan', value: data.summary.operations_slower_than_planned, color: '#dc2626' },
          { label: 'Faster than plan', value: data.summary.operations_faster_than_planned, color: '#16a34a' },
          { label: 'Avg efficiency', value: data.summary.avg_efficiency_ratio ? `${data.summary.avg_efficiency_ratio.toFixed(2)}×` : '—', color: '#2563eb' },
        ].map((s) => (
          <div key={s.label} style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 8, padding: '10px 16px', minWidth: 120 }}>
            <div style={{ fontSize: 22, fontWeight: 700, color: s.color }}>{s.value}</div>
            <div style={{ fontSize: 11, color: '#6b7280' }}>{s.label}</div>
          </div>
        ))}
      </div>

      {/* Apply bar */}
      {approvedCount > 0 && (
        <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: 8, padding: '12px 16px', marginBottom: 16, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontSize: 13, color: '#1d4ed8' }}>
            {approvedCount} operation{approvedCount !== 1 ? 's' : ''} approved for recalibration
          </span>
          <button
            onClick={handleApply}
            disabled={applying}
            style={{ padding: '8px 18px', background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 6, fontSize: 13, cursor: 'pointer', fontWeight: 600 }}
          >
            {applying ? 'Applying...' : 'Apply Approved Changes'}
          </button>
        </div>
      )}

      {error && (
        <div style={{ background: '#fef2f2', border: '1px solid #fca5a5', borderRadius: 6, padding: '10px 14px', marginBottom: 12, fontSize: 13, color: '#dc2626' }}>
          {error}
        </div>
      )}

      {result && (
        <div style={{ background: '#f0fdf4', border: '1px solid #86efac', borderRadius: 6, padding: '10px 14px', marginBottom: 12, fontSize: 13, color: '#16a34a' }}>
          Applied {result.updated?.length} update{result.updated?.length !== 1 ? 's' : ''}. Production plan will recalculate automatically.
        </div>
      )}

      {/* Insights needing action */}
      {insights.length === 0 && (
        <div style={{ background: '#f0fdf4', border: '1px solid #86efac', borderRadius: 8, padding: '16px', marginBottom: 16, fontSize: 13, color: '#16a34a' }}>
          All operations are within 3% of plan. No recalibration needed.
        </div>
      )}

      {insights.map((ins) => {
        const isApproved = ins.bom_operation_id in approvals;
        const approvedVal = approvals[ins.bom_operation_id] ?? ins.recommended_time_per_unit;
        const slower = ins.change_pct > 0;

        return (
          <div key={ins.bom_operation_id} style={{
            background: '#fff',
            border: `1px solid ${isApproved ? '#bfdbfe' : '#e5e7eb'}`,
            borderRadius: 8, marginBottom: 10, overflow: 'hidden',
          }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 16, padding: '14px 16px' }}>
              {/* Approve checkbox */}
              <div style={{ paddingTop: 2 }}>
                <input
                  type="checkbox"
                  checked={isApproved}
                  onChange={() => toggleApproval(ins.bom_operation_id, ins.recommended_time_per_unit)}
                  style={{ width: 16, height: 16, cursor: 'pointer' }}
                />
              </div>

              {/* Operation info */}
              <div style={{ flex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
                  <span style={{ fontWeight: 700, fontSize: 13 }}>{ins.operation_name}</span>
                  <span style={{ fontSize: 11, padding: '2px 7px', borderRadius: 10, background: '#f3f4f6', color: '#374151' }}>{ins.operation_type}</span>
                  <span style={{ fontSize: 11, color: CONF_COLOR[ins.confidence], fontWeight: 600 }}>{ins.confidence} confidence</span>
                  <span style={{ fontSize: 11, color: '#9ca3af' }}>{ins.sample_count} samples</span>
                </div>

                <p style={{ margin: '0 0 10px', fontSize: 12, color: '#374151', lineHeight: 1.5 }}>{ins.insight}</p>

                {/* Metrics row */}
                <div style={{ display: 'flex', gap: 20, fontSize: 12 }}>
                  <div>
                    <span style={{ color: '#6b7280' }}>Planned: </span>
                    <span style={{ fontWeight: 600 }}>{ins.avg_planned_per_unit.toFixed(3)}h/unit</span>
                  </div>
                  <div>
                    <span style={{ color: '#6b7280' }}>Actual: </span>
                    <span style={{ fontWeight: 600, color: slower ? '#dc2626' : '#16a34a' }}>{ins.avg_actual_per_unit.toFixed(3)}h/unit</span>
                  </div>
                  <div>
                    <span style={{ color: '#6b7280' }}>Efficiency: </span>
                    <span style={{ fontWeight: 600, color: slower ? '#dc2626' : '#16a34a' }}>{ins.efficiency_ratio.toFixed(2)}×</span>
                  </div>
                  <div>
                    <span style={{ color: '#6b7280' }}>Change: </span>
                    <span style={{ fontWeight: 600, color: slower ? '#dc2626' : '#16a34a' }}>
                      {ins.change_pct > 0 ? '+' : ''}{ins.change_pct.toFixed(1)}%
                    </span>
                  </div>
                </div>
              </div>

              {/* Value editor */}
              <div style={{ flex: '0 0 180px', textAlign: 'right' }}>
                <div style={{ fontSize: 11, color: '#6b7280', marginBottom: 4 }}>Current → Approved</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, justifyContent: 'flex-end' }}>
                  <span style={{ fontSize: 13, color: '#9ca3af', textDecoration: 'line-through' }}>{ins.current_time_per_unit.toFixed(3)}h</span>
                  <span style={{ color: '#9ca3af' }}>→</span>
                  <input
                    type="number"
                    step="0.001"
                    min="0.001"
                    value={isApproved ? approvedVal : ins.recommended_time_per_unit}
                    disabled={!isApproved}
                    onChange={(e) => setApprovals((prev) => ({ ...prev, [ins.bom_operation_id]: parseFloat(e.target.value) || ins.recommended_time_per_unit }))}
                    style={{
                      width: 72, padding: '4px 6px', fontSize: 13, fontWeight: 700,
                      border: `1px solid ${isApproved ? '#3b82f6' : '#e5e7eb'}`,
                      borderRadius: 4, color: isApproved ? '#1d4ed8' : '#374151',
                      background: isApproved ? '#eff6ff' : '#f9fafb',
                    }}
                  />
                  <span style={{ fontSize: 12, color: '#6b7280' }}>h/unit</span>
                </div>
              </div>
            </div>
          </div>
        );
      })}

      {/* Stable operations (collapsed) */}
      {stable.length > 0 && (
        <details style={{ marginTop: 16 }}>
          <summary style={{ fontSize: 12, color: '#6b7280', cursor: 'pointer', padding: '8px 0' }}>
            {stable.length} operation{stable.length !== 1 ? 's' : ''} within tolerance (no action needed)
          </summary>
          <div style={{ marginTop: 8 }}>
            {stable.map((ins) => (
              <div key={ins.bom_operation_id} style={{ background: '#f9fafb', border: '1px solid #e5e7eb', borderRadius: 6, padding: '8px 12px', marginBottom: 6, fontSize: 12, display: 'flex', gap: 16 }}>
                <span style={{ fontWeight: 600 }}>{ins.operation_name}</span>
                <span style={{ color: '#6b7280' }}>efficiency {ins.efficiency_ratio.toFixed(2)}×</span>
                <span style={{ color: '#16a34a' }}>{ins.change_pct > 0 ? '+' : ''}{ins.change_pct.toFixed(1)}% — within tolerance</span>
                <span style={{ color: '#9ca3af' }}>{ins.sample_count} samples</span>
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

// ── Main page ──────────────────────────────────────────────────────────────

export function AnalyticsPage() {
  const [tab, setTab] = useState<'forecast' | 'calibration'>('forecast');
  const [forecastData, setForecastData] = useState<any>(null);
  const [calibrationData, setCalibrationData] = useState<CalibrationReport | null>(null);
  const [loadingForecast, setLoadingForecast] = useState(false);
  const [loadingCalib, setLoadingCalib] = useState(false);
  const [lookbackWeeks, setLookbackWeeks] = useState(26);

  const loadForecast = useCallback(async () => {
    setLoadingForecast(true);
    try {
      const d = await analyticsApi.getInventoryForecast(lookbackWeeks);
      setForecastData(d);
    } finally {
      setLoadingForecast(false);
    }
  }, [lookbackWeeks]);

  const loadCalibration = useCallback(async () => {
    setLoadingCalib(true);
    try {
      const d = await analyticsApi.getCapacityCalibration();
      setCalibrationData(d);
    } finally {
      setLoadingCalib(false);
    }
  }, []);

  useEffect(() => { loadForecast(); }, [loadForecast]);
  useEffect(() => { loadCalibration(); }, [loadCalibration]);

  const tabStyle = (active: boolean): React.CSSProperties => ({
    padding: '8px 20px', fontSize: 13,
    fontWeight: active ? 700 : 400,
    color: active ? '#1d4ed8' : '#6b7280',
    borderBottom: active ? '2px solid #1d4ed8' : '2px solid transparent',
    background: 'none', border: 'none',
    cursor: 'pointer',
  });

  return (
    <div style={{ padding: 24 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700 }}>Analytics & Insights</h1>
      </div>

      {/* Tabs */}
      <div style={{ display: 'flex', borderBottom: '1px solid #e5e7eb', marginBottom: 20 }}>
        <button style={tabStyle(tab === 'forecast')} onClick={() => setTab('forecast')}>
          Inventory Depletion Forecast
        </button>
        <button style={tabStyle(tab === 'calibration')} onClick={() => setTab('calibration')}>
          Capacity Recalibration
          {calibrationData && calibrationData.summary.operations_needing_update > 0 && (
            <span style={{ marginLeft: 6, background: '#d97706', color: '#fff', borderRadius: 10, fontSize: 10, padding: '1px 6px', fontWeight: 700 }}>
              {calibrationData.summary.operations_needing_update}
            </span>
          )}
        </button>
      </div>

      {tab === 'forecast' && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
            <label style={{ fontSize: 12, color: '#6b7280' }}>
              Lookback:
              <select
                value={lookbackWeeks}
                onChange={(e) => setLookbackWeeks(Number(e.target.value))}
                style={{ marginLeft: 6, fontSize: 12, padding: '3px 6px', border: '1px solid #d1d5db', borderRadius: 4 }}
              >
                <option value={13}>13 weeks (3 months)</option>
                <option value={26}>26 weeks (6 months)</option>
                <option value={52}>52 weeks (1 year)</option>
              </select>
            </label>
            <button
              onClick={loadForecast}
              disabled={loadingForecast}
              style={{ padding: '5px 12px', fontSize: 12, background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 5, cursor: 'pointer' }}
            >
              {loadingForecast ? 'Loading...' : '↻ Refresh'}
            </button>
            {forecastData && (
              <span style={{ fontSize: 11, color: '#9ca3af' }}>as of {forecastData.as_of}</span>
            )}
          </div>
          <div style={{ fontSize: 11, color: '#9ca3af', marginBottom: 12 }}>
            Solid line = historic consumption · Dashed line = projected · Shaded band = confidence interval
          </div>
          <ForecastTab data={forecastData} />
        </>
      )}

      {tab === 'calibration' && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
            <button
              onClick={loadCalibration}
              disabled={loadingCalib}
              style={{ padding: '5px 12px', fontSize: 12, background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 5, cursor: 'pointer' }}
            >
              {loadingCalib ? 'Loading...' : '↻ Refresh'}
            </button>
            {calibrationData && (
              <span style={{ fontSize: 11, color: '#9ca3af' }}>
                {calibrationData.lookback_days} days of history · generated {calibrationData.generated_at}
              </span>
            )}
          </div>
          <div style={{ fontSize: 11, color: '#9ca3af', marginBottom: 12 }}>
            Check the operations you want to recalibrate, optionally edit the approved value, then click Apply.
            The production plan will recalculate automatically after applying.
          </div>
          <CalibrationTab data={calibrationData} onApplied={loadCalibration} />
        </>
      )}
    </div>
  );
}
