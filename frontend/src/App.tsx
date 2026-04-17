import React from 'react';
import { BrowserRouter, Routes, Route, NavLink, Navigate } from 'react-router-dom';
import { Dashboard } from './pages/Dashboard';
import { ImportsPage } from './pages/ImportsPage';
import { ProductionPlanPage } from './pages/ProductionPlanPage';
import { InventoryPage } from './pages/InventoryPage';
import { ProcurementPage } from './pages/ProcurementPage';
import { MasterDataPage } from './pages/MasterDataPage';
import { PricingPage } from './pages/PricingPage';
import { InventoryOrdersPage } from './pages/InventoryOrdersPage';
import { TrackOrderPage } from './pages/TrackOrderPage';
import { LoginPage, AuthCallback } from './pages/LoginPage';
import { AgentHubPage } from './pages/AgentHubPage';
import { AgentConfigPage } from './pages/AgentConfigPage';

function isAuthenticated() {
  return !!localStorage.getItem('token');
}

function Layout({ children }: { children: React.ReactNode }) {
  const navStyle = ({ isActive }: { isActive: boolean }): React.CSSProperties => ({
    display: 'block',
    padding: '8px 16px',
    borderRadius: 6,
    textDecoration: 'none',
    fontSize: 13,
    fontWeight: isActive ? 700 : 400,
    color: isActive ? '#1d4ed8' : '#374151',
    background: isActive ? '#eff6ff' : 'transparent',
    marginBottom: 2,
  });

  return (
    <div style={{ display: 'flex', height: '100vh', overflow: 'hidden' }}>
      <nav style={{ width: 200, background: '#fff', borderRight: '1px solid #e5e7eb', padding: '20px 12px', flexShrink: 0, display: 'flex', flexDirection: 'column' }}>
        <div style={{ fontWeight: 800, fontSize: 15, padding: '0 4px 20px', color: '#111' }}>🪵 WoodPack AI</div>
        <NavLink to="/" end style={navStyle}>Dashboard</NavLink>
        <NavLink to="/production-plan" style={navStyle}>Production Plan</NavLink>
        <NavLink to="/inventory" style={navStyle}>Inventory</NavLink>
        <NavLink to="/inventory-orders" style={navStyle}>Inv. Orders</NavLink>
        <NavLink to="/procurement" style={navStyle}>Procurement</NavLink>
        <NavLink to="/pricing" style={navStyle}>Pricing</NavLink>
        <NavLink to="/master-data" style={navStyle}>Master Data</NavLink>
        <NavLink to="/agents" style={navStyle}>Agent Hub</NavLink>
        <NavLink to="/agent-config" style={navStyle}>Agent Config</NavLink>
        <div style={{ flex: 1 }} />
        <button
          onClick={() => { localStorage.removeItem('token'); window.location.href = '/login'; }}
          style={{ fontSize: 12, color: '#6b7280', background: 'none', border: 'none', cursor: 'pointer', padding: '8px 4px', textAlign: 'left' }}
        >
          Sign out
        </button>
      </nav>
      <main style={{ flex: 1, overflowY: 'auto', background: '#f9fafb' }}>
        {children}
      </main>
    </div>
  );
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  if (!isAuthenticated()) return <Navigate to="/login" replace />;
  return <Layout>{children}</Layout>;
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/auth/callback" element={<AuthCallback />} />
        <Route path="/" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
        <Route path="/production-plan" element={<ProtectedRoute><ProductionPlanPage /></ProtectedRoute>} />
        <Route path="/inventory" element={<ProtectedRoute><InventoryPage /></ProtectedRoute>} />
        <Route path="/procurement" element={<ProtectedRoute><ProcurementPage /></ProtectedRoute>} />
        <Route path="/pricing" element={<ProtectedRoute><PricingPage /></ProtectedRoute>} />
        <Route path="/inventory-orders" element={<ProtectedRoute><InventoryOrdersPage /></ProtectedRoute>} />
        <Route path="/master-data" element={<ProtectedRoute><MasterDataPage /></ProtectedRoute>} />
        <Route path="/agents" element={<ProtectedRoute><AgentHubPage /></ProtectedRoute>} />
        <Route path="/agent-config" element={<ProtectedRoute><AgentConfigPage /></ProtectedRoute>} />
        <Route path="/imports" element={<ProtectedRoute><ImportsPage /></ProtectedRoute>} />
        {/* Public customer tracking — no auth */}
        <Route path="/track/:orderNumber" element={<TrackOrderPage />} />
      </Routes>
    </BrowserRouter>
  );
}
