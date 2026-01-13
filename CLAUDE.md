# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Tally is a real-time control system for ESP32 boards using WebSocket communication. The system consists of a Node.js/TypeScript backend server, a React frontend, and ESP32 client code for Arduino.

## Architecture

### Monorepo Structure

The project uses npm workspaces with three main packages:

- **`packages/shared`**: Shared TypeScript types and constants used by both server and client
- **`packages/server`**: Node.js backend with Express and Socket.IO
- **`packages/client`**: React frontend built with Vite

### WebSocket Communication

The server uses **dual Socket.IO namespaces** for separation of concerns:

- `/esp32` namespace: ESP32 devices connect here
- `/client` namespace: Web browsers connect here

This architecture allows the server to:
1. Receive state updates from ESP32 devices
2. Forward commands from web clients to ESP32 devices
3. Broadcast device state changes to all connected web clients in real-time

### Key Data Flow

1. **ESP32 Registration**: ESP32 connects → sends `esp32:register` → server stores in `StateManager` → broadcasts to web clients
2. **Control Flow**: Web client sends `client:control` → server validates → forwards `server:command` to ESP32 → ESP32 executes → sends `esp32:state_update` → server broadcasts to all web clients
3. **Heartbeat Monitoring**: ESP32 sends `esp32:heartbeat` every 10s → server resets 30s timeout → if timeout expires, device marked offline

## Common Development Commands

```bash
# Install all dependencies
npm install

# IMPORTANT: Build shared package first (required by server and client)
npm run build:shared

# Run development servers (both backend and frontend)
npm run dev

# Run servers individually
npm run dev:server  # Backend on port 3000
npm run dev:client  # Frontend on port 5173

# Build all packages
npm run build

# Build individual packages
npm run build:shared
npm run build:server
npm run build:client

# Start production server (after building)
npm run start
```

## Critical Implementation Files

### Backend Server (packages/server/src/)

- **`services/StateManager.ts`**: Core in-memory state management
  - Stores all ESP32 devices in a `Map<deviceId, ESP32Device>`
  - Implements heartbeat timeout monitoring (30s)
  - Methods: `registerDevice()`, `updateDeviceState()`, `markDeviceOffline()`, `getAllDevices()`

- **`services/ESP32Manager.ts`**: ESP32 WebSocket connection handler
  - Handles `/esp32` namespace connections
  - Event handlers: `register`, `state_update`, `heartbeat`, `disconnect`
  - Maintains `Map<deviceId, Socket>` for sending commands to specific devices
  - Broadcasts device updates to `web-clients` room

- **`services/WebClientManager.ts`**: Web client handler
  - Handles `/client` namespace connections
  - Auto-joins clients to `web-clients` room for broadcasts
  - Processes `client:control` commands and forwards to ESP32Manager
  - Sends initial device list on connection

- **`index.ts`**: Server entry point
  - Initializes Express + Socket.IO with CORS
  - Creates dual namespaces (`/esp32`, `/client`)
  - REST API endpoints: `/health`, `/api/devices`

### Frontend (packages/client/src/)

- **`hooks/useWebSocket.ts`**: Custom hook for WebSocket communication
  - Connects to `${SERVER_URL}/client` namespace
  - Maintains device state and connection status
  - Provides `sendControl()` and `refreshDevices()` methods
  - Auto-reconnection with 5 attempts

- **`components/Dashboard.tsx`**: Main UI component
  - Uses `useWebSocket` hook
  - Displays device grid with stats
  - Shows "No devices" state with testing instructions

- **`components/ESP32Card.tsx`**: Individual device control card
  - Toggle enabled/disabled
  - Slider for value (0-100)
  - Dropdown for mode (manual/auto)
  - Disables controls when device offline

### Shared Package (packages/shared/src/)

- **`types/esp32.types.ts`**: Core type definitions
  - `ESP32Device`: Full device object with id, name, status, state, timestamps
  - `ESP32State`: Device state (enabled, value, mode, customData)

- **`types/messages.types.ts`**: WebSocket message protocol
  - All message types for ESP32 ↔ Server ↔ Client communication
  - Type-safe message interfaces with `type` discriminator

- **`constants/events.ts`**: Event name constants
  - `ESP32_EVENTS`: register, state_update, heartbeat
  - `SERVER_EVENTS`: command, ack, error, device_list, device_update
  - `CLIENT_EVENTS`: control, get_devices

## Module System

**IMPORTANT**: The `@tally/shared` package uses **CommonJS** for Node.js compatibility:

- Shared package compiled to CommonJS format
- Vite (client) configured to handle CommonJS imports via `optimizeDeps`
- Always rebuild shared package after changes: `npm run build:shared`
- Server and client both depend on the shared package being built first

## Testing Without ESP32 Hardware

Open the frontend in your browser, then open DevTools console (F12) and run:

```javascript
// Load Socket.IO client library from CDN
const script = document.createElement('script');
script.src = 'https://cdn.socket.io/4.7.2/socket.io.min.js';
script.onload = () => {
  console.log('✅ Socket.IO loaded!');

  const esp32Socket = io('http://localhost:3000/esp32');

  esp32Socket.on('connect', () => {
    console.log('✅ Connected! Registering test device...');
    esp32Socket.emit('esp32:register', {
      deviceId: 'test-device-001',
      deviceName: 'Test ESP32 Living Room',
      initialState: { enabled: false, value: 50, mode: 'manual' }
    });
  });

  esp32Socket.on('server:command', (data) => {
    console.log('📨 Command received:', data);
    esp32Socket.emit('esp32:state_update', {
      deviceId: 'test-device-001',
      state: data.payload
    });
  });

  esp32Socket.on('server:ack', (data) => {
    console.log('✅ Server ACK:', data.message);
  });

  setInterval(() => {
    esp32Socket.emit('esp32:heartbeat', { deviceId: 'test-device-001' });
    console.log('💓 Heartbeat sent');
  }, 10000);

  console.log('🚀 Test ESP32 device is running!');
};
document.head.appendChild(script);
```

Device will appear in web UI within seconds and respond to all controls.

## ESP32 Hardware Integration

See `esp32-client/README.md` for detailed instructions. Key points:

- Use Arduino IDE or PlatformIO
- Required libraries: SocketIoClient, ArduinoJson
- Update WiFi credentials and server IP in `main.cpp`
- Device auto-registers using MAC address as ID
- Customize `applyState()` function for your hardware

## Adding New Device Properties

1. Extend `ESP32State` in `packages/shared/src/types/esp32.types.ts`
2. Rebuild shared package: `npm run build:shared`
3. Update UI controls in `packages/client/src/components/ESP32Card.tsx`
4. Update ESP32 `applyState()` function in `esp32-client/main.cpp`
5. Rebuild all packages: `npm run build`

## Environment Variables

### Server (.env)
```
PORT=3000
CLIENT_URL=http://localhost:5173
```

### Client (.env)
```
VITE_SERVER_URL=http://localhost:3000
```

## Troubleshooting

**Build errors after changing shared types:**
- Rebuild shared package first: `npm run build:shared`
- Then rebuild server and client

**WebSocket connection issues:**
- Check CORS settings in server `index.ts`
- Verify `CLIENT_URL` environment variable
- Ensure both servers are running

**ESP32 not appearing in UI:**
- Check browser console for WebSocket connection
- Verify server logs show ESP32 connection
- Confirm heartbeat messages are being sent
