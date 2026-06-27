import { API_BASE_URL, apiPost } from '../api/client';

export type ConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'connected';

export interface LocationMessage {
  latitude: number;
  longitude: number;
  inside_safezone: boolean;
  timestamp: string;
  message: string;
}

export interface AlertPayload {
  type: string;
  message: string;
  [key: string]: any;
}

type MessageCallback = (
  msg: LocationMessage | AlertPayload
) => void;

type StatusCallback = (
  status: ConnectionStatus
) => void;

export function getLocationWebSocketUrl(): string {
  const normalizedBase = API_BASE_URL.replace(/\/$/, '');
  const wsPrefix = normalizedBase.replace(/^http/, 'ws');
  return `${wsPrefix}/ws/location/`;
}

export function getAlertsWebSocketUrl(): string {
  const normalizedBase = API_BASE_URL.replace(/\/$/, '');
  const wsPrefix = normalizedBase.replace(/^http/, 'ws');
  return `${wsPrefix}/ws/alerts/`;
}

class SocketService {
  private ws: WebSocket | null = null;
  private url = '';
  private status: ConnectionStatus = 'disconnected';

  private reconnectAttempts = 0;
  private maxReconnectAttempts = 10;
  private baseReconnectInterval = 2000;

  private reconnectTimer: NodeJS.Timeout | null = null;
  private connectTimeoutTimer: NodeJS.Timeout | null = null;

  private messageCallbacks = new Set<MessageCallback>();
  private statusCallbacks = new Set<StatusCallback>();

  private isIntentionalDisconnect = false;

  public connect(
    type: 'location' | 'alerts' = 'location'
  ) {
    const targetUrl =
      type === 'alerts'
        ? getAlertsWebSocketUrl()
        : getLocationWebSocketUrl();

    if (
      (this.status === 'connected' ||
        this.status === 'connecting') &&
      this.url === targetUrl
    ) {
      return;
    }

    this.disconnect();

    this.url = targetUrl;
    this.status = 'connecting';
    this.isIntentionalDisconnect = false;

    this.notifyStatusChange();

    try {
      this.ws = new WebSocket(this.url);

      this.connectTimeoutTimer = setTimeout(() => {
        if (this.status === 'connecting') {
          this.ws?.close();
        }
      }, 10000);

      this.ws.onopen = () => {
        if (this.connectTimeoutTimer) {
          clearTimeout(this.connectTimeoutTimer);
          this.connectTimeoutTimer = null;
        }

        this.status = 'connected';
        this.reconnectAttempts = 0;
        this.notifyStatusChange();
      };

      this.ws.onmessage = (event) => {
        try {
          const parsed = JSON.parse(event.data);

          this.messageCallbacks.forEach((cb) => {
            cb(parsed);
          });
        } catch (err) {
          console.error(err);
        }
      };

      this.ws.onerror = (err) => {
        console.warn(err);
      };

      this.ws.onclose = () => {
        this.status = 'disconnected';
        this.notifyStatusChange();

        if (!this.isIntentionalDisconnect) {
          this.scheduleReconnect();
        }
      };
    } catch (err) {
      console.error(err);
      this.scheduleReconnect();
    }
  }

  public disconnect() {
    this.isIntentionalDisconnect = true;

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    if (this.connectTimeoutTimer) {
      clearTimeout(this.connectTimeoutTimer);
      this.connectTimeoutTimer = null;
    }

    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }

    this.status = 'disconnected';
    this.notifyStatusChange();
  }

  public send(data: unknown): boolean {
    if (
      this.ws &&
      this.status === 'connected'
    ) {
      try {
        this.ws.send(JSON.stringify(data));
        return true;
      } catch {
        return false;
      }
    }

    return false;
  }

  public sendLocation(
    latitude: number,
    longitude: number
  ): boolean {
    const payload = {
      type: 'location_update',
      latitude,
      longitude,
    };

    const sent = this.send(payload);

    if (!sent) {
      void this.sendLocationFallback(
        latitude,
        longitude
      );
    }

    return sent;
  }

  private async sendLocationFallback(
    latitude: number,
    longitude: number
  ) {
    try {
      await apiPost('/locations/location/update/', {
        lng: longitude,
        lat: latitude,
      });
    } catch (err) {
      console.error(err);
    }
  }

  private scheduleReconnect() {
    if (
      this.reconnectTimer ||
      this.reconnectAttempts >=
        this.maxReconnectAttempts
    ) {
      return;
    }

    const delay =
      this.baseReconnectInterval *
      Math.pow(1.5, this.reconnectAttempts);

    this.reconnectAttempts++;

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect(
        this.url.includes('/alerts/')
          ? 'alerts'
          : 'location'
      );
    }, delay);
  }

  public subscribeToMessages(
    callback: MessageCallback
  ) {
    this.messageCallbacks.add(callback);

    return () => {
      this.messageCallbacks.delete(callback);
    };
  }

  public subscribeToStatus(
    callback: StatusCallback
  ) {
    this.statusCallbacks.add(callback);
    callback(this.status);

    return () => {
      this.statusCallbacks.delete(callback);
    };
  }

  public getStatus() {
    return this.status;
  }

  private notifyStatusChange() {
    this.statusCallbacks.forEach((cb) =>
      cb(this.status)
    );
  }
}

export const socketService =
  new SocketService();

export const webSocketService = socketService;