import { ESP32State } from './esp32.types';

// Base message structure
export interface BaseMessage {
  type: string;
  timestamp: number;
}

// ============================================
// ESP32 → Server Messages
// ============================================

export interface ESP32RegisterMessage extends BaseMessage {
  type: 'esp32:register';
  deviceId: string;
  deviceName?: string;
  initialState: ESP32State;
}

export interface ESP32StateUpdateMessage extends BaseMessage {
  type: 'esp32:state_update';
  deviceId: string;
  state: Partial<ESP32State>;
}

export interface ESP32HeartbeatMessage extends BaseMessage {
  type: 'esp32:heartbeat';
  deviceId: string;
}

// ============================================
// Server → ESP32 Messages
// ============================================

export interface ServerCommandMessage extends BaseMessage {
  type: 'server:command';
  command: 'set_state' | 'restart' | 'ping';
  payload: any;
}

export interface ServerAckMessage extends BaseMessage {
  type: 'server:ack';
  success: boolean;
  message?: string;
}

export interface ServerErrorMessage extends BaseMessage {
  type: 'server:error';
  message: string;
  code?: string;
}

// ============================================
// Web Client → Server Messages
// ============================================

export interface WebClientControlMessage extends BaseMessage {
  type: 'client:control';
  deviceId: string;
  action: string;
  payload?: any;
}

export interface WebClientGetDevicesMessage extends BaseMessage {
  type: 'client:get_devices';
}

export interface WebClientSubscribeMessage extends BaseMessage {
  type: 'client:subscribe';
  deviceId?: string;
}

// ============================================
// Server → Web Client Messages
// ============================================

export interface ServerDeviceListMessage extends BaseMessage {
  type: 'server:device_list';
  devices: any[]; // ESP32Device[]
}

export interface ServerDeviceUpdateMessage extends BaseMessage {
  type: 'server:device_update';
  device: any; // ESP32Device
}

// ============================================
// Message Type Unions
// ============================================

export type ESP32Message =
  | ESP32RegisterMessage
  | ESP32StateUpdateMessage
  | ESP32HeartbeatMessage;

export type ServerMessage =
  | ServerCommandMessage
  | ServerAckMessage
  | ServerErrorMessage
  | ServerDeviceListMessage
  | ServerDeviceUpdateMessage;

export type WebClientMessage =
  | WebClientControlMessage
  | WebClientGetDevicesMessage
  | WebClientSubscribeMessage;
