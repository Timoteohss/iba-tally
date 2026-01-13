import { useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { ESP32Device, SERVER_EVENTS, CLIENT_EVENTS } from '@tally/shared';

const SERVER_URL = import.meta.env.VITE_SERVER_URL || 'http://localhost:3000';

interface MCX500State {
  connected: boolean;
  authenticated: boolean;
  host: string;
  live: number | null;
  staging: number | null;
}

interface UseWebSocketReturn {
  isConnected: boolean;
  devices: ESP32Device[];
  mcx500: MCX500State;
  sendControl: (deviceId: string, action: string, payload?: any) => void;
  refreshDevices: () => void;
  setCameraNumber: (deviceId: string, cameraNumber: number | null) => Promise<void>;
}

export const useWebSocket = (): UseWebSocketReturn => {
  const [isConnected, setIsConnected] = useState(false);
  const [devices, setDevices] = useState<ESP32Device[]>([]);
  const [mcx500, setMcx500] = useState<MCX500State>({
    connected: false,
    authenticated: false,
    host: '',
    live: null,
    staging: null,
  });
  const socketRef = useRef<Socket | null>(null);

  useEffect(() => {
    console.log('[WebSocket] Connecting to server:', `${SERVER_URL}/client`);

    const socket = io(`${SERVER_URL}/client`, {
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionAttempts: 5,
      reconnectionDelayMax: 5000,
    });

    socketRef.current = socket;

    socket.on('connect', () => {
      console.log('[WebSocket] Connected to server');
      setIsConnected(true);
    });

    socket.on('disconnect', () => {
      console.log('[WebSocket] Disconnected from server');
      setIsConnected(false);
    });

    socket.on('connect_error', (error) => {
      console.error('[WebSocket] Connection error:', error.message);
      setIsConnected(false);
    });

    // Device list update
    socket.on(SERVER_EVENTS.DEVICE_LIST, (data) => {
      console.log('[WebSocket] Received device list:', data.devices.length, 'devices');
      setDevices(data.devices);
    });

    // Individual device update
    socket.on(SERVER_EVENTS.DEVICE_UPDATE, (data) => {
      console.log('[WebSocket] Device update:', data.device.id);
      setDevices((prev) => {
        const index = prev.findIndex((d) => d.id === data.device.id);
        if (index >= 0) {
          const updated = [...prev];
          updated[index] = data.device;
          return updated;
        } else {
          return [...prev, data.device];
        }
      });
    });

    // MCX-500 connection status
    socket.on('mcx500:connection', (data) => {
      console.log('[WebSocket] MCX-500 connection:', data);
      setMcx500((prev) => ({
        ...prev,
        connected: data.connected,
        authenticated: data.authenticated ?? false,
        host: data.host,
      }));
    });

    // MCX-500 camera state
    socket.on('mcx500:camera_state', (data) => {
      console.log('[WebSocket] MCX-500 camera state:', data);
      setMcx500((prev) => ({
        ...prev,
        live: data.live,
        staging: data.staging,
      }));
    });

    socket.on(SERVER_EVENTS.ACK, (data) => {
      if (!data.success) {
        console.warn('[WebSocket] Command failed:', data.message);
      }
    });

    socket.on(SERVER_EVENTS.ERROR, (data) => {
      console.error('[WebSocket] Server error:', data.message);
    });

    return () => {
      socket.disconnect();
    };
  }, []);

  const sendControl = (deviceId: string, action: string, payload?: any) => {
    if (socketRef.current?.connected) {
      socketRef.current.emit(CLIENT_EVENTS.CONTROL, {
        deviceId,
        action,
        payload,
        timestamp: Date.now(),
      });
    }
  };

  const refreshDevices = () => {
    if (socketRef.current?.connected) {
      socketRef.current.emit(CLIENT_EVENTS.GET_DEVICES);
    }
  };

  const setCameraNumber = async (deviceId: string, cameraNumber: number | null) => {
    try {
      const response = await fetch(`${SERVER_URL}/api/devices/${deviceId}/camera`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cameraNumber }),
      });

      if (!response.ok) {
        console.error('[WebSocket] Failed to set camera number');
      }
    } catch (error) {
      console.error('[WebSocket] Error setting camera number:', error);
    }
  };

  return {
    isConnected,
    devices,
    mcx500,
    sendControl,
    refreshDevices,
    setCameraNumber,
  };
};
