import { Socket } from 'socket.io';
import { StateManager } from './StateManager';
import { ESP32Manager } from './ESP32Manager';
import { CLIENT_EVENTS, SERVER_EVENTS } from '@tally/shared';

interface MCX500Status {
  isConnected: () => boolean;
  getCurrentState: () => { live: number | null; staging: number | null };
  getHost: () => string;
}

export class WebClientManager {
  private mcx500: MCX500Status | null = null;

  constructor(
    private stateManager: StateManager,
    private esp32Manager: ESP32Manager
  ) {}

  /**
   * Set MCX-500 manager reference for initial status broadcast
   */
  setMCX500Manager(mcx500: MCX500Status): void {
    this.mcx500 = mcx500;
  }

  /**
   * Handle new web client connection
   */
  handleConnection(socket: Socket): void {
    console.log(`[WebClientManager] New connection: ${socket.id}`);

    // Join web clients room for broadcasts
    socket.join('web-clients');

    // Send initial device list immediately
    this.sendDeviceList(socket);

    // Send MCX-500 status if available
    this.sendMCX500Status(socket);

    // Control command handler
    socket.on(CLIENT_EVENTS.CONTROL, (data) => {
      this.handleControlCommand(socket, data);
    });

    // Get devices handler
    socket.on(CLIENT_EVENTS.GET_DEVICES, () => {
      this.sendDeviceList(socket);
    });

    // Subscribe handler (optional for future use)
    socket.on(CLIENT_EVENTS.SUBSCRIBE, (data) => {
      this.handleSubscribe(socket, data);
    });

    // Disconnection handler
    socket.on('disconnect', () => {
      console.log(`[WebClientManager] Client disconnected: ${socket.id}`);
    });

    // Error handler
    socket.on('error', (error) => {
      console.error(`[WebClientManager] Socket error (${socket.id}):`, error);
    });

    console.log(`[WebClientManager] Client ${socket.id} joined web-clients room`);
  }

  /**
   * Handle control command from web client
   */
  private handleControlCommand(socket: Socket, data: any): void {
    try {
      const { deviceId, action, payload } = data;

      if (!deviceId || !action) {
        console.warn(`[WebClientManager] Invalid control command from ${socket.id}`);
        socket.emit(SERVER_EVENTS.ERROR, {
          message: 'Invalid control command. deviceId and action are required.',
          type: 'server:error',
          timestamp: Date.now(),
        });
        return;
      }

      // Check if device exists
      const device = this.stateManager.getDevice(deviceId);
      if (!device) {
        socket.emit(SERVER_EVENTS.ACK, {
          success: false,
          message: 'Device not found',
          type: 'server:ack',
          timestamp: Date.now(),
        });
        return;
      }

      // Check if device is online
      if (device.status === 'offline') {
        socket.emit(SERVER_EVENTS.ACK, {
          success: false,
          message: 'Device is offline',
          type: 'server:ack',
          timestamp: Date.now(),
        });
        return;
      }

      // Send command to ESP32
      const success = this.esp32Manager.sendCommandToDevice(deviceId, action, payload);

      // Send acknowledgment to web client
      socket.emit(SERVER_EVENTS.ACK, {
        success,
        message: success ? 'Command sent to device' : 'Failed to send command to device',
        type: 'server:ack',
        timestamp: Date.now(),
      });

      console.log(`[WebClientManager] Control command from ${socket.id}: ${action} on ${deviceId}`);
    } catch (error) {
      console.error(`[WebClientManager] Error in handleControlCommand:`, error);
      socket.emit(SERVER_EVENTS.ERROR, {
        message: 'Internal server error processing control command',
        type: 'server:error',
        timestamp: Date.now(),
      });
    }
  }

  /**
   * Send device list to web client
   */
  private sendDeviceList(socket: Socket): void {
    const devices = this.stateManager.getAllDevices();

    socket.emit(SERVER_EVENTS.DEVICE_LIST, {
      devices,
      type: 'server:device_list',
      timestamp: Date.now(),
    });

    console.log(`[WebClientManager] Sent device list to ${socket.id} (${devices.length} devices)`);
  }

  /**
   * Handle subscription request (for future use)
   */
  private handleSubscribe(socket: Socket, data: any): void {
    const { deviceId } = data;

    if (deviceId) {
      // Subscribe to specific device updates
      socket.join(`device-${deviceId}`);
      console.log(`[WebClientManager] Client ${socket.id} subscribed to device ${deviceId}`);
    } else {
      // Already in web-clients room for all updates
      console.log(`[WebClientManager] Client ${socket.id} subscribed to all devices`);
    }
  }

  /**
   * Send MCX-500 status to web client
   */
  private sendMCX500Status(socket: Socket): void {
    if (!this.mcx500) return;

    const connected = this.mcx500.isConnected();
    const state = this.mcx500.getCurrentState();

    // Send connection status
    socket.emit('mcx500:connection', {
      connected,
      authenticated: connected,
      host: this.mcx500.getHost(),
      timestamp: Date.now(),
    });

    // Send camera state if connected
    if (connected) {
      socket.emit('mcx500:camera_state', {
        live: state.live,
        staging: state.staging,
        tuple: [state.live, state.staging],
        timestamp: Date.now(),
      });
    }

    console.log(`[WebClientManager] Sent MCX-500 status to ${socket.id} (connected: ${connected})`);
  }
}
