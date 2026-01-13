/**
 * MCX-500 Connection Test Script
 * Run with: MCX500_PASSWORD='yourpassword' node mcx500-test.js
 */

const WebSocket = require('ws');
const { encode, decode } = require('@msgpack/msgpack');

const HOST = process.env.MCX500_HOST || '192.168.18.93';
const PORT = process.env.MCX500_PORT || 80;
const PASSWORD = process.env.MCX500_PASSWORD || '';

// Button ID to Camera mappings
const BUTTON_TO_CAMERA_A = {
  '0x10000001': 1,
  '0x10000002': 2,
  '0x10000003': 3,
  '0x10000004': 4,
  '0x10000005': 5, // INT
};

const BUTTON_TO_CAMERA_B = {
  '0x10000011': 1,
  '0x10000012': 2,
  '0x10000013': 3,
  '0x10000014': 4,
  '0x10000015': 5, // INT
};

// Current state
let cameraState = {
  live: null,
  staging: null,
};

const url = `ws://${HOST}:${PORT}/linear`;
console.log(`Connecting to ${url}...`);

const ws = new WebSocket(url, {
  origin: `http://${HOST}`,
  headers: {
    'Host': `${HOST}`,
    'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
  },
});

ws.binaryType = 'arraybuffer';

let msgId = 0;
let authenticated = false;

function encryptPassword(password, keyE, keyN) {
  if (!password) return '';
  return password
    .split('')
    .map((c) => (c.charCodeAt(0) * keyE) % keyN)
    .join(',');
}

function printCameraState() {
  console.log(`\n========================================`);
  console.log(`  LIVE (Program):    Camera ${cameraState.live || '?'}`);
  console.log(`  STAGING (Preview): Camera ${cameraState.staging || '?'}`);
  console.log(`========================================\n`);
}

function processLedStatus(data) {
  // data is like {"0x10000004": 1} or {"0x10000002": 7}
  // LED value 1 = on (selected), 7 = off (or other state)

  for (const [buttonId, ledValue] of Object.entries(data)) {
    // Check if it's a Bus A (Live) button
    if (BUTTON_TO_CAMERA_A[buttonId] !== undefined) {
      if (ledValue === 1) {
        const camera = BUTTON_TO_CAMERA_A[buttonId];
        if (cameraState.live !== camera) {
          cameraState.live = camera;
          console.log(`[STATE] LIVE changed to Camera ${camera}`);
          printCameraState();
        }
      }
    }

    // Check if it's a Bus B (Staging) button
    // LED value 3 = staging selected (green), 1 = also possible
    if (BUTTON_TO_CAMERA_B[buttonId] !== undefined) {
      if (ledValue === 3 || ledValue === 1) {
        const camera = BUTTON_TO_CAMERA_B[buttonId];
        if (cameraState.staging !== camera) {
          cameraState.staging = camera;
          console.log(`[STATE] STAGING changed to Camera ${camera}`);
          printCameraState();
        }
      }
    }
  }
}

function processScanButton(buttonId, action) {
  // action 1 = button down (press)
  if (action !== 1) return;

  // Check Bus A (Live)
  if (BUTTON_TO_CAMERA_A[buttonId] !== undefined) {
    const camera = BUTTON_TO_CAMERA_A[buttonId];
    cameraState.live = camera;
    console.log(`[STATE] LIVE changed to Camera ${camera}`);
    printCameraState();
  }

  // Check Bus B (Staging)
  if (BUTTON_TO_CAMERA_B[buttonId] !== undefined) {
    const camera = BUTTON_TO_CAMERA_B[buttonId];
    cameraState.staging = camera;
    console.log(`[STATE] STAGING changed to Camera ${camera}`);
    printCameraState();
  }
}

ws.on('open', () => {
  console.log('WebSocket connected!');
  console.log('[S] Sending READ request...');
  ws.send(encode([0, ++msgId, 'READ', '']));
});

ws.on('message', (data) => {
  try {
    const decoded = decode(new Uint8Array(data));
    const msgType = decoded[0];

    // Debug: log all type 2 (notify) messages
    if (msgType === 2) {
      console.log('[NOTIFY]', decoded[1], JSON.stringify(decoded[2]).substring(0, 100));
    }

    // Type 1 = Response
    if (msgType === 1) {
      const result = decoded[3];

      if (Array.isArray(result) && result[0] === 'AUTHENTICATION_RESULT') {
        const status = result[1];
        const keyE = result[2];
        const keyN = result[3];

        if (status === 401 && !authenticated) {
          console.log('[AUTH] Sending credentials...');
          const encrypted = encryptPassword(PASSWORD, keyE, keyN);
          ws.send(encode([0, ++msgId, 'AUTHENTICATION_CHECK', encrypted]));
        } else if (status === 0) {
          console.log('[AUTH] *** SUCCESS! ***');
          authenticated = true;

          // Start polling for status
          console.log('[S] Starting POLLING...');
          ws.send(encode([0, ++msgId, 'POLLING', '']));

          // Set up periodic polling
          setInterval(() => {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(encode([0, ++msgId, 'POLLING', '']));
            }
          }, 1000);
        }
      }
    }

    // Type 2 = Notify (real-time updates)
    if (msgType === 2) {
      const method = decoded[1];
      const params = decoded[2];

      if (method === 'LED_STATUS' && typeof params === 'object') {
        processLedStatus(params);
      }

      if (method === 'SCAN_BUTTON' && Array.isArray(params)) {
        const [buttonId, action] = params;
        processScanButton(buttonId, action);
      }
    }

  } catch (error) {
    // Ignore parse errors
  }
});

ws.on('error', (error) => {
  console.error('WebSocket error:', error.message);
});

ws.on('close', (code, reason) => {
  console.log(`WebSocket closed. Code: ${code}`);
});

console.log('Press Ctrl+C to exit...\n');

// Handle graceful shutdown
process.on('SIGINT', () => {
  console.log('\nClosing connection...');
  ws.close();
  process.exit(0);
});
