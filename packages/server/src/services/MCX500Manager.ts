import WebSocket from 'ws';
import { encode, decode } from '@msgpack/msgpack';
import { Server as SocketServer } from 'socket.io';
import { StateManager } from './StateManager';
import { ESP32Manager } from './ESP32Manager';

/**
 * MCX-500 Button IDs for video inputs
 */
const BUTTON_TO_CAMERA_A: Record<string, number> = {
  '0x10000001': 1,
  '0x10000002': 2,
  '0x10000003': 3,
  '0x10000004': 4,
  '0x10000005': 5, // INT
};

const BUTTON_TO_CAMERA_B: Record<string, number> = {
  '0x10000011': 1,
  '0x10000012': 2,
  '0x10000013': 3,
  '0x10000014': 4,
  '0x10000015': 5, // INT
};

// Reverse mapping: camera number to button ID
const CAMERA_TO_BUTTON_A: Record<number, string> = {
  1: '0x10000001',
  2: '0x10000002',
  3: '0x10000003',
  4: '0x10000004',
  5: '0x10000005',
};

const CAMERA_TO_BUTTON_B: Record<number, string> = {
  1: '0x10000011',
  2: '0x10000012',
  3: '0x10000013',
  4: '0x10000014',
  5: '0x10000015',
};

interface MCX500Config {
  host: string;
  port: number;
  password: string;
  reconnectInterval: number;
  maxReconnectAttempts: number;
}

interface CameraState {
  live: number | null;
  staging: number | null;
}

type CameraStateListener = (state: CameraState) => void;

/**
 * MCX500Manager - Connects to Sony MCX-500 and monitors camera states
 *
 * Protocol:
 * 1. Connect to ws://host:port/linear with origin header
 * 2. Send READ request: [0, msgId, 'READ', '']
 * 3. Receive AUTHENTICATION_RESULT with keys: [1, msgId, null, ['AUTHENTICATION_RESULT', 401, keyE, keyN]]
 * 4. Encrypt password: (charCode * keyE) % keyN, joined by commas
 * 5. Send AUTHENTICATION_CHECK: [0, msgId, 'AUTHENTICATION_CHECK', encryptedPassword]
 * 6. May need to retry once (MCX-500 quirk)
 * 7. Success when status = 0: ['AUTHENTICATION_RESULT', 0, keyE, keyN]
 * 8. Then poll for status and listen for LED_STATUS notifications
 */
export class MCX500Manager {
  private ws: WebSocket | null = null;
  private config: MCX500Config;
  private connected: boolean = false;
  private authenticated: boolean = false;
  private reconnectAttempts: number = 0;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private msgId: number = 0;
  private pollingTimer: NodeJS.Timeout | null = null;
  private isShuttingDown: boolean = false;

  // Encryption keys from MCX-500
  private keyE: number = 0;
  private keyN: number = 0;

  // Current camera state
  private currentState: CameraState = {
    live: null,
    staging: null,
  };

  // Listeners for state changes
  private stateListeners: Set<CameraStateListener> = new Set();

  constructor(
    private io: SocketServer,
    private stateManager: StateManager,
    private esp32Manager: ESP32Manager,
    config?: Partial<MCX500Config>
  ) {
    this.config = {
      host: config?.host || process.env.MCX500_HOST || '192.168.18.93',
      port: config?.port || Number(process.env.MCX500_PORT) || 80,
      password: config?.password || process.env.MCX500_PASSWORD || '',
      reconnectInterval: config?.reconnectInterval || 5000,
      maxReconnectAttempts: config?.maxReconnectAttempts || -1, // -1 = infinite
    };
  }

  /**
   * Initialize and connect to MCX-500
   */
  async initialize(): Promise<void> {
    console.log('[MCX500] Initializing MCX-500 manager...');
    console.log(`[MCX500] Host: ${this.config.host}:${this.config.port}`);
    await this.connect();
  }

  /**
   * Encrypt password using MCX-500's dynamic keys
   * Each character is transformed: (charCode * keyE) % keyN
   * Results are joined with commas
   */
  private encryptPassword(password: string): string {
    if (!password || !this.keyE || !this.keyN) return '';
    return password
      .split('')
      .map((c) => (c.charCodeAt(0) * this.keyE) % this.keyN)
      .join(',');
  }

  /**
   * Connect to MCX-500 WebSocket
   */
  private async connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      const url = `ws://${this.config.host}:${this.config.port}/linear`;
      console.log(`[MCX500] Connecting to ${url}...`);

      try {
        // Must include origin header for MCX-500 to accept connection
        this.ws = new WebSocket(url, {
          origin: `http://${this.config.host}`,
          headers: {
            Host: this.config.host,
            'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
          },
        });
        (this.ws as any).binaryType = 'arraybuffer';

        this.ws.on('open', () => {
          console.log('[MCX500] WebSocket connected!');
          this.connected = true;
          this.reconnectAttempts = 0;

          // Step 1: Send READ request to get authentication keys
          console.log('[MCX500] Sending READ request...');
          this.sendRequest('READ', '');

          resolve();
        });

        this.ws.on('message', (data: Buffer) => {
          this.handleMessage(data);
        });

        this.ws.on('error', (error) => {
          console.error('[MCX500] WebSocket error:', error.message);
        });

        this.ws.on('close', (code, reason) => {
          console.log(`[MCX500] Disconnected (code: ${code})`);
          this.connected = false;
          this.authenticated = false;
          this.stopPolling();
          this.broadcastConnectionStatus(false);
          this.scheduleReconnect();
        });

        // Timeout for initial connection
        setTimeout(() => {
          if (!this.connected) {
            reject(new Error('Connection timeout'));
          }
        }, 10000);
      } catch (error) {
        console.error('[MCX500] Failed to create WebSocket:', error);
        this.scheduleReconnect();
        reject(error);
      }
    });
  }

  /**
   * Send a request message to MCX-500
   * Format: [0, msgId, method, params]
   */
  private sendRequest(method: string, params: string): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;

    const packet = [0, ++this.msgId, method, params];
    this.ws.send(encode(packet));
  }

  /**
   * Send a notify message to MCX-500
   * Format: [2, method, params]
   */
  private sendNotify(method: string, params: unknown[]): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;

    const packet = [2, method, params];
    this.ws.send(encode(packet));
  }

  /**
   * Handle incoming WebSocket messages
   */
  private handleMessage(data: Buffer): void {
    try {
      const decoded = decode(new Uint8Array(data)) as unknown[];

      if (!Array.isArray(decoded) || decoded.length < 2) {
        return;
      }

      const messageType = decoded[0];

      // Type 1 = Response
      if (messageType === 1) {
        const result = decoded[3];
        this.handleResponse(result);
      }

      // Type 2 = Notify (real-time updates)
      if (messageType === 2) {
        const method = decoded[1] as string;
        const params = decoded[2];
        this.handleNotify(method, params);
      }
    } catch (error) {
      // Ignore parse errors
    }
  }

  /**
   * Handle response messages
   */
  private handleResponse(result: unknown): void {
    if (!Array.isArray(result)) return;

    const [method, status, keyE, keyN] = result as [string, number, number, number];

    if (method === 'AUTHENTICATION_RESULT') {
      // Store encryption keys
      if (typeof keyE === 'number' && typeof keyN === 'number') {
        this.keyE = keyE;
        this.keyN = keyN;
      }

      if (status === 401 && !this.authenticated) {
        // Not authenticated - send credentials
        console.log('[MCX500] Sending credentials...');
        const encrypted = this.encryptPassword(this.config.password);
        this.sendRequest('AUTHENTICATION_CHECK', encrypted);
      } else if (status === 0) {
        // Authentication successful!
        console.log('[MCX500] *** Authentication successful! ***');
        this.authenticated = true;
        this.broadcastConnectionStatus(true);

        // Start polling for status
        this.startPolling();
      } else {
        console.log(`[MCX500] Auth status: ${status}`);
      }
    }
  }

  /**
   * Handle notify messages from MCX-500
   */
  private handleNotify(method: string, params: unknown): void {
    // LED_STATUS notifications contain camera state changes
    if (method === 'LED_STATUS' && typeof params === 'object' && params !== null) {
      this.processLedStatus(params as Record<string, number>);
    }

    // SCAN_BUTTON notifications when buttons are pressed physically
    if (method === 'SCAN_BUTTON' && Array.isArray(params)) {
      const [buttonId, action] = params as [string, number];
      if (action === 1) {
        // Button down
        this.processButtonPress(buttonId);
      }
    }
  }

  /**
   * Process LED_STATUS notification to detect camera state changes
   * LED value 1 = live camera selected (Bus A)
   * LED value 3 = staging camera selected (Bus B)
   */
  private processLedStatus(data: Record<string, number>): void {
    let changed = false;

    for (const [buttonId, ledValue] of Object.entries(data)) {
      // Check Bus A (Program/Live) - LED value 1 = selected
      if (BUTTON_TO_CAMERA_A[buttonId] !== undefined && ledValue === 1) {
        const camera = BUTTON_TO_CAMERA_A[buttonId];
        if (this.currentState.live !== camera) {
          console.log(`[MCX500] LIVE changed: ${this.currentState.live} → ${camera}`);
          this.currentState.live = camera;
          changed = true;
        }
      }

      // Check Bus B (Preview/Staging) - LED value 3 = selected
      if (BUTTON_TO_CAMERA_B[buttonId] !== undefined && (ledValue === 3 || ledValue === 1)) {
        const camera = BUTTON_TO_CAMERA_B[buttonId];
        if (this.currentState.staging !== camera) {
          console.log(`[MCX500] STAGING changed: ${this.currentState.staging} → ${camera}`);
          this.currentState.staging = camera;
          changed = true;
        }
      }
    }

    if (changed) {
      this.onStateChanged();
    }
  }

  /**
   * Process physical button press
   */
  private processButtonPress(buttonId: string): void {
    let changed = false;

    // Check Bus A (Program/Live)
    if (BUTTON_TO_CAMERA_A[buttonId] !== undefined) {
      const camera = BUTTON_TO_CAMERA_A[buttonId];
      if (this.currentState.live !== camera) {
        console.log(`[MCX500] LIVE changed (button): ${this.currentState.live} → ${camera}`);
        this.currentState.live = camera;
        changed = true;
      }
    }

    // Check Bus B (Preview/Staging)
    if (BUTTON_TO_CAMERA_B[buttonId] !== undefined) {
      const camera = BUTTON_TO_CAMERA_B[buttonId];
      if (this.currentState.staging !== camera) {
        console.log(`[MCX500] STAGING changed (button): ${this.currentState.staging} → ${camera}`);
        this.currentState.staging = camera;
        changed = true;
      }
    }

    if (changed) {
      this.onStateChanged();
    }
  }

  /**
   * Called when camera state changes
   */
  private onStateChanged(): void {
    console.log(`[MCX500] Camera state: LIVE=${this.currentState.live}, STAGING=${this.currentState.staging}`);

    // Update tally states for all ESP32 devices
    this.updateTallyStates();

    // Broadcast to web clients
    this.broadcastCameraState();

    // Notify listeners
    this.notifyListeners();
  }

  /**
   * Update tally states for all devices based on camera assignments
   */
  private updateTallyStates(): void {
    const allDevices = this.stateManager.getAllDevices();

    for (const device of allDevices) {
      if (device.cameraNumber === undefined) continue;

      let newTallyState: 'none' | 'staging' | 'live';

      // Priority: live > staging > none
      if (device.cameraNumber === this.currentState.live) {
        newTallyState = 'live';
      } else if (device.cameraNumber === this.currentState.staging) {
        newTallyState = 'staging';
      } else {
        newTallyState = 'none';
      }

      // Only update if state changed
      if (device.state.tallyState !== newTallyState) {
        console.log(
          `[MCX500] Device ${device.id} (camera ${device.cameraNumber}): ${device.state.tallyState} → ${newTallyState}`
        );

        // Update state in StateManager
        this.stateManager.updateDeviceState(device.id, { tallyState: newTallyState });

        // Send command to ESP32
        this.esp32Manager.sendCommandToDevice(device.id, 'set_state', {
          tallyState: newTallyState,
        });
      }
    }
  }

  /**
   * Broadcast camera state to all web clients
   */
  private broadcastCameraState(): void {
    this.io.of('/client').to('web-clients').emit('mcx500:camera_state', {
      live: this.currentState.live,
      staging: this.currentState.staging,
      tuple: [this.currentState.live, this.currentState.staging],
      timestamp: Date.now(),
    });

    // Also broadcast updated device list
    this.io.of('/client').to('web-clients').emit('server:device_list', {
      devices: this.stateManager.getAllDevices(),
    });
  }

  /**
   * Broadcast connection status to all clients
   */
  private broadcastConnectionStatus(connected: boolean): void {
    this.io.of('/client').to('web-clients').emit('mcx500:connection', {
      connected,
      authenticated: this.authenticated,
      host: this.config.host,
      timestamp: Date.now(),
    });
  }

  /**
   * Start polling MCX-500 for status updates
   */
  private startPolling(): void {
    this.stopPolling();

    console.log('[MCX500] Starting polling...');

    // Poll every 1 second
    this.pollingTimer = setInterval(() => {
      this.sendRequest('POLLING', '');
    }, 1000);

    // Send initial poll
    this.sendRequest('POLLING', '');
  }

  /**
   * Stop polling
   */
  private stopPolling(): void {
    if (this.pollingTimer) {
      clearInterval(this.pollingTimer);
      this.pollingTimer = null;
    }
  }

  /**
   * Press a button on MCX-500
   */
  pressButton(buttonId: string, holdTime: number = 50): void {
    // Button down
    this.sendNotify('SCAN_BUTTON', [buttonId, 1]);

    // Button up after holdTime
    setTimeout(() => {
      this.sendNotify('SCAN_BUTTON', [buttonId, 2]);
    }, holdTime);
  }

  /**
   * Set live camera (Program bus)
   */
  setLive(camera: number): void {
    const buttonId = CAMERA_TO_BUTTON_A[camera];
    if (buttonId) {
      console.log(`[MCX500] Setting live camera to ${camera}`);
      this.pressButton(buttonId);
    }
  }

  /**
   * Set staging camera (Preview bus)
   */
  setStaging(camera: number): void {
    const buttonId = CAMERA_TO_BUTTON_B[camera];
    if (buttonId) {
      console.log(`[MCX500] Setting staging camera to ${camera}`);
      this.pressButton(buttonId);
    }
  }

  /**
   * Perform a CUT transition
   */
  cut(): void {
    console.log('[MCX500] Performing CUT transition');
    this.pressButton('0x10002000');
  }

  /**
   * Perform an AUTO transition
   */
  autoTrans(): void {
    console.log('[MCX500] Performing AUTO transition');
    this.pressButton('0x10001000');
  }

  /**
   * Schedule reconnection attempt
   */
  private scheduleReconnect(): void {
    // Don't reconnect if shutting down
    if (this.isShuttingDown) {
      return;
    }

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
    }

    if (
      this.config.maxReconnectAttempts !== -1 &&
      this.reconnectAttempts >= this.config.maxReconnectAttempts
    ) {
      console.log('[MCX500] Max reconnection attempts reached');
      return;
    }

    this.reconnectAttempts++;
    console.log(
      `[MCX500] Scheduling reconnection attempt ${this.reconnectAttempts} in ${this.config.reconnectInterval}ms...`
    );

    this.reconnectTimer = setTimeout(async () => {
      if (this.isShuttingDown) return;
      try {
        await this.connect();
      } catch (error: any) {
        console.error('[MCX500] Reconnection failed:', error.message);
      }
    }, this.config.reconnectInterval);
  }

  /**
   * Add a listener for state changes
   */
  onStateChange(listener: CameraStateListener): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  /**
   * Notify all listeners of state change
   */
  private notifyListeners(): void {
    for (const listener of this.stateListeners) {
      try {
        listener({ ...this.currentState });
      } catch (error) {
        console.error('[MCX500] Listener error:', error);
      }
    }
  }

  /**
   * Get current camera state
   */
  getCurrentState(): CameraState {
    return { ...this.currentState };
  }

  /**
   * Get current state as tuple [live, staging]
   */
  getStateTuple(): [number | null, number | null] {
    return [this.currentState.live, this.currentState.staging];
  }

  /**
   * Check if connected to MCX-500
   */
  isConnected(): boolean {
    return this.connected && this.authenticated;
  }

  /**
   * Get MCX-500 host address
   */
  getHost(): string {
    return this.config.host;
  }

  /**
   * Disconnect from MCX-500
   */
  disconnect(): void {
    console.log('[MCX500] Disconnecting...');

    // Set shutdown flag to prevent reconnection attempts
    this.isShuttingDown = true;

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    this.stopPolling();

    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }

    this.connected = false;
    this.authenticated = false;
  }
}
