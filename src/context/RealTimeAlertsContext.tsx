import React, { createContext, useContext, useState, useEffect, ReactNode, useCallback } from 'react';
import { webSocketService, ConnectionStatus, AlertPayload } from '../services/WebSocketService';
import { ttsService } from '../utils/tts';

export interface AlertLogItem extends AlertPayload {
  id: string;
  timestamp: Date;
}

interface RealTimeAlertsContextType {
  alerts: AlertLogItem[];
  status: ConnectionStatus;
  clearAlerts: () => void;
  simulateAlert: (message: string) => void;
  reconnect: () => void;
}

const RealTimeAlertsContext = createContext<RealTimeAlertsContextType | undefined>(undefined);

export function RealTimeAlertsProvider({ children }: { children: ReactNode }) {
  const [alerts, setAlerts] = useState<AlertLogItem[]>([]);
  const [status, setStatus] = useState<ConnectionStatus>('disconnected');

  /**
   * Action to clear the history list of alerts.
   */
  const clearAlerts = useCallback(() => {
    setAlerts([]);
  }, []);

  /**
   * Triggers reconnection attempts.
   */
  const reconnect = useCallback(() => {
    webSocketService.connect();
  }, []);

  /**
   * Simulates receiving a WebSocket JSON alert.
   * Useful for testing without needing the backend running.
   */
  const simulateAlert = useCallback((message: string) => {
    console.log('[AlertsContext] Simulating local alert arrival:', message);
    const mockPayload: AlertPayload = {
      type: 'alert',
      message: message,
    };
    
    // Process simulated alert exactly like a real WS alert
    handleIncomingAlert(mockPayload);
  }, []);

  /**
   * Unified helper to process and log alert payloads.
   */
  const handleIncomingAlert = useCallback((payload: AlertPayload) => {
    const newItem: AlertLogItem = {
      ...payload,
      id: `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      timestamp: new Date(),
    };

    // Prepend the new alert to keep latest events at the top
    setAlerts((prev) => [newItem, ...prev]);

    // Automatically trigger Text-to-Speech narration
    if (payload.type === 'alert' && payload.message) {
      console.log('[AlertsContext] Automatic speech narration triggered:', payload.message);
      ttsService.speak(payload.message);
    }
  }, []);

  // Initialize and clean up WebSocket subscriptions on mount/unmount
  useEffect(() => {
    console.log('[RealTimeAlertsProvider] Initializing WS connection');
    
    // Auto-connect to backend WebSocket
    webSocketService.connect();

    // Subscribe to status changes
    const unsubscribeStatus = webSocketService.subscribeToStatus((wsStatus: ConnectionStatus) => {
      setStatus(wsStatus);
    });

    // Subscribe to incoming alerts
    const unsubscribeMessages = webSocketService.subscribeToMessages((payload) => {
      if (payload && typeof payload === 'object' && 'type' in payload && 'message' in payload) {
        handleIncomingAlert(payload as AlertPayload);
      }
    });

    return () => {
      console.log('[RealTimeAlertsProvider] Unmounting, cleaning up subscriptions');
      unsubscribeStatus();
      unsubscribeMessages();
      webSocketService.disconnect();
      ttsService.stop();
    };
  }, [handleIncomingAlert]);

  return (
    <RealTimeAlertsContext.Provider
      value={{
        alerts,
        status,
        clearAlerts,
        simulateAlert,
        reconnect,
      }}
    >
      {children}
    </RealTimeAlertsContext.Provider>
  );
}

/**
 * Custom hook to easily access real-time alerts state in UI screens.
 */
export function useRealTimeAlerts() {
  const context = useContext(RealTimeAlertsContext);
  if (!context) {
    throw new Error('useRealTimeAlerts must be used within a RealTimeAlertsProvider');
  }
  return context;
}
