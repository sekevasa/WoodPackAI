import React, { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';

// ── Shared WebSocket context ───────────────────────────────────────────────
// A single WS connection is maintained at the app level via WebSocketProvider.
// Components subscribe via useWebSocketEvent — no duplicate connections.

type Listener = (data: any) => void;

interface WSContextValue {
  connected: boolean;
  subscribe: (eventType: string, fn: Listener) => () => void;
}

const WSContext = createContext<WSContextValue>({
  connected: false,
  subscribe: () => () => {},
});

export function WebSocketProvider({ children }: { children: React.ReactNode }) {
  const [connected, setConnected] = useState(false);
  const listenersRef = useRef<Map<string, Set<Listener>>>(new Map());
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    const connect = () => {
      const ws = new WebSocket('ws://localhost:8000/ws');
      wsRef.current = ws;

      ws.onopen = () => setConnected(true);
      ws.onclose = () => {
        setConnected(false);
        setTimeout(connect, 3000);
      };
      ws.onmessage = (e) => {
        try {
          const data = JSON.parse(e.data);
          const handlers = listenersRef.current.get(data.type);
          if (handlers) handlers.forEach((fn) => fn(data));
          // Also notify wildcard listeners
          const wildcards = listenersRef.current.get('*');
          if (wildcards) wildcards.forEach((fn) => fn(data));
        } catch {}
      };
    };

    connect();
    return () => wsRef.current?.close();
  }, []);

  const subscribe = useCallback((eventType: string, fn: Listener) => {
    if (!listenersRef.current.has(eventType)) {
      listenersRef.current.set(eventType, new Set());
    }
    listenersRef.current.get(eventType)!.add(fn);
    return () => listenersRef.current.get(eventType)?.delete(fn);
  }, []);

  return React.createElement(WSContext.Provider, { value: { connected, subscribe } }, children);
}

/** Subscribe to a specific WebSocket event type. */
export function useWebSocketEvent(eventType: string, onEvent: (data: any) => void) {
  const { subscribe } = useContext(WSContext);
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  useEffect(() => {
    return subscribe(eventType, (data) => onEventRef.current(data));
  }, [eventType, subscribe]);
}

/** Returns the current WS connection status. */
export function useWebSocketConnected(): boolean {
  return useContext(WSContext).connected;
}
