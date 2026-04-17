import React, { useEffect, useState } from 'react';
import { authApi } from '../api/client';

export function LoginPage() {
  const [devLoading, setDevLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const err = params.get('error');
    if (err) {
      const messages: Record<string, string> = {
        invalid_grant: 'Auth code expired or already used — please try again.',
        access_denied: 'Access was denied.',
        internal_error: 'An internal error occurred — please try again.',
        token_verification_failed: 'Token verification failed — please try again.',
      };
      setError(messages[err] || `OAuth error: ${err}`);
    }
  }, []);

  const handleLogin = async () => {
    const url = await authApi.getLoginUrl();
    window.location.href = url;
  };

  const handleDevLogin = async () => {
    setDevLoading(true);
    try {
      const data = await authApi.devToken();
      localStorage.setItem('token', data.access_token);
      window.location.href = '/';
    } finally {
      setDevLoading(false);
    }
  };

  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh', background: '#f9fafb' }}>
      <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 12, padding: 40, textAlign: 'center', maxWidth: 360 }}>
        <div style={{ fontSize: 32, marginBottom: 8 }}>🪵</div>
        <h1 style={{ margin: '0 0 8px', fontSize: 22, fontWeight: 700 }}>WoodPack AI</h1>
        <p style={{ color: '#6b7280', fontSize: 14, marginBottom: 28 }}>
          Multi-agent operations platform for wooden packaging
        </p>
        {error && (
          <div style={{ background: '#fef2f2', border: '1px solid #fca5a5', borderRadius: 6, padding: '10px 14px', marginBottom: 16, fontSize: 13, color: '#dc2626', textAlign: 'left' }}>
            {error}
          </div>
        )}
        <button
          onClick={handleLogin}
          style={{
            width: '100%', padding: '12px 0', background: '#1d4ed8', color: '#fff',
            border: 'none', borderRadius: 8, cursor: 'pointer', fontWeight: 600, fontSize: 15,
            marginBottom: 12,
          }}
        >
          Sign in with Google
        </button>
        <button
          onClick={handleDevLogin}
          disabled={devLoading}
          style={{
            width: '100%', padding: '10px 0', background: '#f3f4f6', color: '#374151',
            border: '1px solid #d1d5db', borderRadius: 8, cursor: 'pointer', fontWeight: 500, fontSize: 13,
          }}
        >
          {devLoading ? 'Signing in...' : '🛠 Dev Login (DEBUG mode only)'}
        </button>
      </div>
    </div>
  );
}

export function AuthCallback() {
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const token = params.get('token');
    if (token) {
      localStorage.setItem('token', token);
      window.location.href = '/';
    }
  }, []);
  return <div style={{ padding: 40, textAlign: 'center' }}>Authenticating...</div>;
}
