// Tally light states
export type TallyState = 'none' | 'staging' | 'live';

export interface ESP32Device {
  id: string;                      // Unique identifier (e.g., MAC address)
  name: string;                    // Friendly name
  status: 'online' | 'offline';    // Connection status
  lastSeen: number;                // Timestamp of last activity
  connectedAt: number;             // Connection timestamp
  state: ESP32State;               // Current device state
  cameraNumber?: number;           // Assigned camera number for tally
}

export interface ESP32State {
  enabled: boolean;                // Device enabled/disabled
  value: number;                   // Generic value 0-100 (PWM, sensor, etc.)
  mode: 'auto' | 'manual';         // Operating mode
  tallyState: TallyState;          // Tally light state: none, staging, live
  customData?: Record<string, any>; // Extensible custom properties
}

export interface ESP32Config {
  heartbeatInterval: number;       // Milliseconds between heartbeats
  reconnectAttempts: number;       // Max reconnection attempts
  reconnectDelay: number;          // Milliseconds between reconnect attempts
}

// MCX-500 Camera State
export interface MCX500CameraState {
  live: number;                    // Camera number on Program bus (1-5)
  staging: number;                 // Camera number on Preview bus (1-5)
  tuple: [number, number];         // [live, staging] tuple
  timestamp: number;               // Last update timestamp
}

export interface MCX500ConnectionStatus {
  connected: boolean;
  host: string;
  timestamp: number;
}
