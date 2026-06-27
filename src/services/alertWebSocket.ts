export type AlertPriority = 'low' | 'high' | 'critical';

export type BboxEntry = {
  bbox: [number, number, number, number];
  label: string;
  confidence: number;
};

export type AlertMessage = {
  type: 'alert';
  id: string;
  session_id: string;
  priority: AlertPriority;
  message: string;
  object?: string;
  zone?: string;
  bbox?: [number, number, number, number];
  confidence?: number;
  bboxes?: BboxEntry[];
};

export type StatusMessage = {
  type: 'status';
  state: 'clear' | 'active';
  message: string;
};

export type WsMessage = AlertMessage | StatusMessage;

export type AlertCallback = (msg: AlertMessage) => void;
export type StatusCallback = (msg: StatusMessage) => void;
export type ErrorCallback = (err: string) => void;

const RECONNECT_BASE_MS = 1000;
const RECONNECT_MAX_MS = 15000;

export class AlertWebSocketClient {
  private ws: WebSocket | null = null;
  private url: string;
  private shouldReconnect = false;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  private onAlertCb: AlertCallback | null = null;
  private onStatusCb: StatusCallback | null = null;
  private onErrorCb: ErrorCallback | null = null;
  private onConnectCb: (() => void) | null = null;
  private onDisconnectCb: (() => void) | null = null;

  constructor(url?: string) {
    // this.url = url ?? 'ws://192.168.1.107:8001/ws/alerts/';
    this.url = url ?? 'ws://192.168.1.66:8001/ws/alerts/';
  }

  connect() {
    if (this.ws?.readyState === WebSocket.OPEN) return;
    this.shouldReconnect = true;
    this.reconnectAttempts = 0;
    this._connect();
  }

  private _connect() {
    if (!this.shouldReconnect) return;

    this.ws = new WebSocket(this.url);

    this.ws.onopen = () => {
      this.reconnectAttempts = 0;
      this.onConnectCb?.();
    };

    this.ws.onmessage = (event) => {
      try {
        const parsed = JSON.parse(event.data) as WsMessage;
        if (parsed.type === 'alert') {
          this.onAlertCb?.(parsed);
        } else if (parsed.type === 'status') {
          this.onStatusCb?.(parsed);
        }
      } catch {
        console.warn('[AlertWS] Non-JSON message:', event.data);
      }
    };

    this.ws.onerror = () => {
      this.onErrorCb?.('WebSocket error');
    };

    this.ws.onclose = () => {
      this.ws = null;
      this.onDisconnectCb?.();
      this._scheduleReconnect();
    };
  }

  private _scheduleReconnect() {
    if (!this.shouldReconnect) return;
    const delay = Math.min(
      RECONNECT_BASE_MS * Math.pow(2, this.reconnectAttempts),
      RECONNECT_MAX_MS,
    );
    this.reconnectAttempts++;
    this.reconnectTimer = setTimeout(() => this._connect(), delay);
  }

  disconnect() {
    this.shouldReconnect = false;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.close();
      this.ws = null;
    }
  }

  onAlert(cb: AlertCallback) { this.onAlertCb = cb; return this; }
  onStatus(cb: StatusCallback) { this.onStatusCb = cb; return this; }
  onError(cb: ErrorCallback) { this.onErrorCb = cb; return this; }
  onConnect(cb: () => void) { this.onConnectCb = cb; return this; }
  onDisconnect(cb: () => void) { this.onDisconnectCb = cb; return this; }
}