# Tally - ESP32 Control Server

Real-time control server for ESP32 boards using WebSocket communication.

## Tech Stack

- **Backend**: Node.js, TypeScript, Express, Socket.IO
- **Frontend**: React, TypeScript, Vite, Socket.IO Client
- **Architecture**: Monorepo with npm workspaces
- **Communication**: WebSocket (dual namespaces for ESP32 and web clients)
- **Storage**: In-memory state management

## Project Structure

```
tally/
├── packages/
│   ├── shared/     # Shared types and constants
│   ├── server/     # Backend service
│   └── client/     # React frontend
└── esp32-client/   # Example ESP32 Arduino code
```

## Quick Start

```bash
# Install dependencies
npm install

# Build shared package
npm run build:shared

# Start development servers
npm run dev
```

This will start:
- Backend server on `http://localhost:3000`
- React dev server on `http://localhost:5173`

## WebSocket Endpoints

- ESP32: `ws://localhost:3000/esp32`
- Web Client: `ws://localhost:3000/client`

## Testing Without ESP32 Hardware

1. Start the development servers: `npm run dev`
2. Open the frontend in your browser (usually `http://localhost:5173` or `http://localhost:5174`)
3. Open **Browser DevTools Console** (press F12)
4. **Paste and run** this complete script:

```javascript
// Load Socket.IO client library from CDN
const script = document.createElement('script');
script.src = 'https://cdn.socket.io/4.7.2/socket.io.min.js';
script.onload = () => {
  console.log('✅ Socket.IO loaded!');

  // Connect to the ESP32 namespace
  const esp32Socket = io('http://localhost:3000/esp32');

  // Handle connection
  esp32Socket.on('connect', () => {
    console.log('✅ Connected! Registering test device...');

    // Register as a test ESP32 device
    esp32Socket.emit('esp32:register', {
      deviceId: 'test-device-001',
      deviceName: 'Test ESP32 Living Room',
      initialState: { enabled: false, value: 50, mode: 'manual' }
    });
  });

  // Handle commands from server (when you use the UI controls)
  esp32Socket.on('server:command', (data) => {
    console.log('📨 Command received:', data);

    // Simulate responding to the command
    esp32Socket.emit('esp32:state_update', {
      deviceId: 'test-device-001',
      state: data.payload
    });
  });

  // Handle server acknowledgments
  esp32Socket.on('server:ack', (data) => {
    console.log('✅ Server ACK:', data.message);
  });

  // Send heartbeat every 10 seconds
  setInterval(() => {
    esp32Socket.emit('esp32:heartbeat', { deviceId: 'test-device-001' });
    console.log('💓 Heartbeat sent');
  }, 10000);

  console.log('🚀 Test ESP32 device is running! Check the UI.');
};
document.head.appendChild(script);
```

**What you should see:**
- Device appears in the UI within seconds
- Controls become active (toggle, slider, mode selector)
- Console logs show real-time communication
- Try the controls - watch commands in the console!

**To test multiple devices**, change `deviceId` and run the script again with a different ID.

## Production Build

```bash
npm run build
npm run start
```

## License

MIT
