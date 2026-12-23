import { getAuthToken } from './api';
import type { AdminChatMessage, AdminChatThread } from './types';

export type ChatSocketEvent =
  | { event: 'chat:ready'; userId: number; onlineAdmins: number }
  | { event: 'chat:presence'; onlineAdmins: number }
  | { event: 'chat:thread_created'; thread: AdminChatThread; message: AdminChatMessage }
  | { event: 'chat:message_created'; thread: AdminChatThread; message: AdminChatMessage }
  | { event: 'chat:thread_updated'; thread: AdminChatThread };

type Listener = (data: ChatSocketEvent) => void;

class AdminChatSocketClient {
  private ws: WebSocket | null = null;
  private listeners = new Set<Listener>();
  private reconnectTimer: number | null = null;
  private shouldConnect = false;
  private retryCount = 0;

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  connect(): void {
    this.shouldConnect = true;
    const token = getAuthToken();
    if (!token) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws/admin-chat`;

    try {
      const ws = new WebSocket(wsUrl);
      this.ws = ws;

      ws.addEventListener('open', () => {
        this.retryCount = 0;
        const currentToken = getAuthToken();
        if (currentToken) {
          ws.send(JSON.stringify({ type: 'auth', token: currentToken }));
        } else {
          ws.close();
        }
      });

      ws.addEventListener('message', (evt) => {
        try {
          const parsed = JSON.parse(String(evt.data)) as ChatSocketEvent;
          if (!parsed || typeof parsed.event !== 'string') return;
          for (const listener of this.listeners) {
            listener(parsed);
          }
        } catch {
          // ignore malformed messages
        }
      });

      ws.addEventListener('close', (evt) => {
        this.ws = null;
        if (!this.shouldConnect || evt.code === 4401) return;
        const delay = Math.min(15000, 1000 * Math.pow(1.6, this.retryCount));
        this.retryCount += 1;
        this.reconnectTimer = window.setTimeout(() => {
          this.connect();
        }, delay);
      });

      ws.addEventListener('error', () => {
        // close event handles reconnection
      });
    } catch {
      // ignore constructor errors
    }
  }

  disconnect(): void {
    this.shouldConnect = false;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.retryCount = 0;
  }
}

export const adminChatSocket = new AdminChatSocketClient();
