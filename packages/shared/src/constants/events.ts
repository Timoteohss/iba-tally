// ESP32 Events (ESP32 → Server)
export const ESP32_EVENTS = {
  REGISTER: 'esp32:register',
  STATE_UPDATE: 'esp32:state_update',
  HEARTBEAT: 'esp32:heartbeat',
  DISCONNECT: 'esp32:disconnect',
} as const;

// Server Events (Server → ESP32 or Web Client)
export const SERVER_EVENTS = {
  COMMAND: 'server:command',
  ACK: 'server:ack',
  ERROR: 'server:error',
  DEVICE_LIST: 'server:device_list',
  DEVICE_UPDATE: 'server:device_update',
} as const;

// Web Client Events (Web Client → Server)
export const CLIENT_EVENTS = {
  CONTROL: 'client:control',
  GET_DEVICES: 'client:get_devices',
  SUBSCRIBE: 'client:subscribe',
} as const;

// MCX-500 Events (MCX500Manager → Web Clients)
export const MCX500_EVENTS = {
  CAMERA_STATE: 'mcx500:camera_state',
  CONNECTION: 'mcx500:connection',
  CONTROL: 'mcx500:control',
} as const;

// Connection Events
export const CONNECTION_EVENTS = {
  CONNECT: 'connection',
  DISCONNECT: 'disconnect',
  ERROR: 'error',
} as const;

// Type exports for type safety
export type ESP32Event = typeof ESP32_EVENTS[keyof typeof ESP32_EVENTS];
export type ServerEvent = typeof SERVER_EVENTS[keyof typeof SERVER_EVENTS];
export type ClientEvent = typeof CLIENT_EVENTS[keyof typeof CLIENT_EVENTS];
export type MCX500Event = typeof MCX500_EVENTS[keyof typeof MCX500_EVENTS];
export type ConnectionEvent = typeof CONNECTION_EVENTS[keyof typeof CONNECTION_EVENTS];
