import express from 'express';
import { createServer } from 'http';
import { Server as SocketServer } from 'socket.io';
import cors from 'cors';
import dotenv from 'dotenv';
import { StateManager } from './services/StateManager';
import { ESP32Manager } from './services/ESP32Manager';
import { WebClientManager } from './services/WebClientManager';
import { MCX500Manager } from './services/MCX500Manager';

// Load environment variables
dotenv.config();

const app = express();
const httpServer = createServer(app);

// Configure Socket.IO with CORS and debugging
const io = new SocketServer(httpServer, {
  cors: {
    origin: process.env.NODE_ENV === 'production'
      ? process.env.CLIENT_URL
      : true, // Allow all origins in development
    methods: ['GET', 'POST'],
    credentials: true,
  },
  // Allow both polling and websocket transports
  transports: ['polling', 'websocket'],
  // Increase timeouts for debugging
  pingTimeout: 60000,
  pingInterval: 25000,
});

// Debug: Log all Engine.IO level events
io.engine.on('connection', (rawSocket) => {
  console.log(`[Engine.IO] Raw connection: ${rawSocket.id}`);
  console.log(`[Engine.IO] Transport: ${rawSocket.transport.name}`);
});

io.engine.on('connection_error', (err) => {
  console.log(`[Engine.IO] Connection error:`);
  console.log(`  Code: ${err.code}`);
  console.log(`  Message: ${err.message}`);
  console.log(`  Context: ${JSON.stringify(err.context)}`);
});

// Middleware
app.use(cors({
  origin: process.env.NODE_ENV === 'production'
    ? process.env.CLIENT_URL
    : true, // Allow all origins in development
  credentials: true,
}));
app.use(express.json());

// Debug: Log all incoming requests
app.use((req, res, next) => {
  if (req.path.includes('socket.io')) {
    console.log(`[HTTP] ${req.method} ${req.path}`);
    console.log(`[HTTP] Query: ${JSON.stringify(req.query)}`);
  }
  next();
});

// Initialize services
const stateManager = new StateManager();
const esp32Manager = new ESP32Manager(io, stateManager);
const webClientManager = new WebClientManager(stateManager, esp32Manager);

// Initialize MCX-500 Manager (optional - connects to video switcher)
let mcx500Manager: MCX500Manager | null = null;
const MCX500_ENABLED = process.env.MCX500_ENABLED !== 'false';

if (MCX500_ENABLED) {
  mcx500Manager = new MCX500Manager(io, stateManager, esp32Manager, {
    host: process.env.MCX500_HOST || '192.168.18.93',
    port: Number(process.env.MCX500_PORT) || 80,
    password: process.env.MCX500_PASSWORD || '',
  });

  // Wire MCX500Manager to WebClientManager for initial status broadcasts
  webClientManager.setMCX500Manager(mcx500Manager);

  // Wire MCX500Manager to ESP32Manager for initial tally state on device connect
  esp32Manager.setCameraStateProvider(mcx500Manager);

  // Initialize MCX-500 connection asynchronously
  mcx500Manager.initialize().catch((error) => {
    console.error('[MCX500] Failed to initialize:', error.message);
    console.log('[MCX500] Will retry connection in background...');
  });
}

// REST API Endpoints

/**
 * Health check endpoint
 */
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: Date.now(),
    devices: {
      total: stateManager.getDeviceCount(),
      online: stateManager.getOnlineDeviceCount(),
    },
    connections: {
      esp32: esp32Manager.getConnectedDeviceCount(),
    },
  });
});

/**
 * Get all devices (REST alternative to WebSocket)
 */
app.get('/api/devices', (req, res) => {
  res.json({
    devices: stateManager.getAllDevices(),
    timestamp: Date.now(),
  });
});

/**
 * Get specific device
 */
app.get('/api/devices/:deviceId', (req, res) => {
  const { deviceId } = req.params;
  const device = stateManager.getDevice(deviceId);

  if (!device) {
    return res.status(404).json({
      error: 'Device not found',
      timestamp: Date.now(),
    });
  }

  res.json({
    device,
    timestamp: Date.now(),
  });
});

/**
 * Set camera number for a device
 */
app.put('/api/devices/:deviceId/camera', (req, res) => {
  const { deviceId } = req.params;
  const { cameraNumber } = req.body;

  // Validate camera number
  if (cameraNumber !== undefined && cameraNumber !== null) {
    if (typeof cameraNumber !== 'number' || cameraNumber < 1) {
      return res.status(400).json({
        error: 'Camera number must be a positive integer or null to unassign',
        timestamp: Date.now(),
      });
    }
  }

  const device = stateManager.setCameraNumber(deviceId, cameraNumber ?? undefined);

  if (!device) {
    return res.status(404).json({
      error: 'Device not found',
      timestamp: Date.now(),
    });
  }

  // Broadcast the updated device to all web clients
  io.of('/client').to('web-clients').emit('server:device_update', { device });

  res.json({
    success: true,
    device,
    timestamp: Date.now(),
  });
});

/**
 * Update tally states based on staging/live camera numbers
 * Body: { staging: number, live: number }
 * Example: { staging: 1, live: 2 } - Camera 1 is staging, Camera 2 is live
 * If staging === live, the device gets 'live' (priority)
 */
app.post('/api/tally', (req, res) => {
  const { staging, live } = req.body;

  // Validate input
  if (typeof staging !== 'number' || typeof live !== 'number') {
    return res.status(400).json({
      error: 'Both staging and live must be numbers',
      timestamp: Date.now(),
    });
  }

  if (staging < 1 || live < 1) {
    return res.status(400).json({
      error: 'Camera numbers must be positive integers',
      timestamp: Date.now(),
    });
  }

  console.log(`[Tally] Received update: staging=${staging}, live=${live}`);

  const allDevices = stateManager.getAllDevices();
  const updatedDevices: string[] = [];

  for (const device of allDevices) {
    if (device.cameraNumber === undefined) continue;

    let newTallyState: 'none' | 'staging' | 'live';

    // Priority: live > staging > none
    if (device.cameraNumber === live) {
      newTallyState = 'live';
    } else if (device.cameraNumber === staging) {
      newTallyState = 'staging';
    } else {
      newTallyState = 'none';
    }

    // Only update if state changed
    if (device.state.tallyState !== newTallyState) {
      console.log(`[Tally] Device ${device.id} (camera ${device.cameraNumber}): ${device.state.tallyState} → ${newTallyState}`);

      // Update state in StateManager
      stateManager.updateDeviceState(device.id, { tallyState: newTallyState });

      // Send command to ESP32
      esp32Manager.sendCommandToDevice(device.id, 'set_state', { tallyState: newTallyState });

      updatedDevices.push(device.id);
    }
  }

  // Broadcast updates to web clients
  io.of('/client').to('web-clients').emit('server:device_list', {
    devices: stateManager.getAllDevices(),
  });

  res.json({
    success: true,
    staging,
    live,
    updatedDevices,
    timestamp: Date.now(),
  });
});

/**
 * Get MCX-500 camera state
 * Returns: { live: number, staging: number, tuple: [number, number], connected: boolean }
 */
app.get('/api/mcx500/state', (req, res) => {
  if (!mcx500Manager) {
    return res.status(503).json({
      error: 'MCX-500 integration not enabled',
      timestamp: Date.now(),
    });
  }

  const state = mcx500Manager.getCurrentState();
  res.json({
    live: state.live,
    staging: state.staging,
    tuple: mcx500Manager.getStateTuple(),
    connected: mcx500Manager.isConnected(),
    timestamp: Date.now(),
  });
});

/**
 * Control MCX-500 cameras
 * Body: { action: 'setLive' | 'setStaging' | 'cut' | 'autoTrans', camera?: number }
 */
app.post('/api/mcx500/control', (req, res) => {
  if (!mcx500Manager) {
    return res.status(503).json({
      error: 'MCX-500 integration not enabled',
      timestamp: Date.now(),
    });
  }

  if (!mcx500Manager.isConnected()) {
    return res.status(503).json({
      error: 'MCX-500 not connected',
      timestamp: Date.now(),
    });
  }

  const { action, camera } = req.body;

  switch (action) {
    case 'setLive':
      if (typeof camera !== 'number' || camera < 1 || camera > 5) {
        return res.status(400).json({
          error: 'Camera must be a number between 1 and 5',
          timestamp: Date.now(),
        });
      }
      mcx500Manager.setLive(camera);
      break;

    case 'setStaging':
      if (typeof camera !== 'number' || camera < 1 || camera > 5) {
        return res.status(400).json({
          error: 'Camera must be a number between 1 and 5',
          timestamp: Date.now(),
        });
      }
      mcx500Manager.setStaging(camera);
      break;

    case 'cut':
      mcx500Manager.cut();
      break;

    case 'autoTrans':
      mcx500Manager.autoTrans();
      break;

    default:
      return res.status(400).json({
        error: 'Invalid action. Must be: setLive, setStaging, cut, or autoTrans',
        timestamp: Date.now(),
      });
  }

  res.json({
    success: true,
    action,
    camera,
    timestamp: Date.now(),
  });
});

/**
 * Root endpoint
 */
app.get('/', (req, res) => {
  res.json({
    name: 'Tally ESP32 Control Server',
    version: '1.0.0',
    endpoints: {
      health: '/health',
      devices: '/api/devices',
      device: '/api/devices/:deviceId',
      setCamera: 'PUT /api/devices/:deviceId/camera',
      tally: 'POST /api/tally',
      mcx500State: 'GET /api/mcx500/state',
      mcx500Control: 'POST /api/mcx500/control',
    },
    websocket: {
      esp32: '/esp32',
      client: '/client',
      events: {
        mcx500CameraState: 'mcx500:camera_state',
        mcx500Connection: 'mcx500:connection',
      },
    },
    mcx500: {
      enabled: MCX500_ENABLED,
      connected: mcx500Manager?.isConnected() ?? false,
      host: process.env.MCX500_HOST || '192.168.18.93',
    },
  });
});

// WebSocket Namespaces

/**
 * Default namespace - for Arduino ESP32 clients (library doesn't support namespaces)
 */
io.on('connection', (socket) => {
  console.log(`[Server] Default namespace connection: ${socket.id}`);
  esp32Manager.handleConnection(socket);
});

/**
 * ESP32 namespace - for ESP32 device connections (browser testing)
 */
io.of('/esp32').on('connection', (socket) => {
  esp32Manager.handleConnection(socket);
});

/**
 * Client namespace - for web client connections
 */
io.of('/client').on('connection', (socket) => {
  webClientManager.handleConnection(socket);
});

// Server startup
const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || '0.0.0.0';

httpServer.listen(Number(PORT), HOST, () => {
  console.log('\n' + '='.repeat(50));
  console.log('🚀 Tally ESP32 Control Server');
  console.log('='.repeat(50));
  console.log(`📡 Server running on ${HOST}:${PORT}`);
  console.log(`🌐 HTTP: http://localhost:${PORT}`);
  console.log(`🔌 WebSocket namespaces:`);
  console.log(`   - ESP32:  ws://localhost:${PORT}/esp32`);
  console.log(`   - Client: ws://localhost:${PORT}/client`);
  console.log(`📊 Health check: http://localhost:${PORT}/health`);
  console.log(`📋 API docs: http://localhost:${PORT}`);
  if (MCX500_ENABLED) {
    console.log(`🎥 MCX-500: ws://${process.env.MCX500_HOST || '192.168.18.93'}/linear`);
    console.log(`   - Camera state: GET /api/mcx500/state`);
    console.log(`   - Control: POST /api/mcx500/control`);
    console.log(`   - WS events: mcx500:camera_state, mcx500:connection`);
  }
  console.log('='.repeat(50) + '\n');
});

// Graceful shutdown
let isShuttingDown = false;

function shutdown(signal: string) {
  if (isShuttingDown) {
    console.log('[Server] Force exit...');
    process.exit(1);
  }

  isShuttingDown = true;
  console.log(`\n[Server] ${signal} received, shutting down gracefully...`);

  mcx500Manager?.disconnect();

  // Force exit after 3 seconds if graceful shutdown fails
  const forceExitTimer = setTimeout(() => {
    console.log('[Server] Force exit due to timeout');
    process.exit(1);
  }, 3000);

  httpServer.close(() => {
    clearTimeout(forceExitTimer);
    console.log('[Server] Server closed');
    process.exit(0);
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

// Error handling
process.on('unhandledRejection', (reason, promise) => {
  console.error('[Server] Unhandled Rejection at:', promise, 'reason:', reason);
});

process.on('uncaughtException', (error) => {
  console.error('[Server] Uncaught Exception:', error);
  process.exit(1);
});
