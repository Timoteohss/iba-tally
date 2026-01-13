import { Server as SocketServer, Socket } from 'socket.io';
import { StateManager } from './StateManager';
import { ESP32_EVENTS, SERVER_EVENTS } from '@tally/shared';

interface CameraStateProvider {
  getCurrentState: () => { live: number | null; staging: number | null };
  isConnected: () => boolean;
}

export class ESP32Manager {
  private esp32Sockets: Map<string, Socket>;
  private cameraStateProvider: CameraStateProvider | null = null;

  constructor(
    private io: SocketServer,
    private stateManager: StateManager
  ) {
    this.esp32Sockets = new Map();
  }

  /**
   * Set camera state provider (MCX500Manager) for initial tally state
   */
  setCameraStateProvider(provider: CameraStateProvider): void {
    this.cameraStateProvider = provider;
  }

  /**
   * Handle new ESP32 connection
   */
  handleConnection(socket: Socket): void {
    console.log(`[ESP32Manager] New connection attempt: ${socket.id}`);

    // Registration handler
    socket.on(ESP32_EVENTS.REGISTER, (data) => {
      this.handleRegister(socket, data);
    });

    // State update handler
    socket.on(ESP32_EVENTS.STATE_UPDATE, (data) => {
      this.handleStateUpdate(socket, data);
    });

    // Heartbeat handler
    socket.on(ESP32_EVENTS.HEARTBEAT, (data) => {
      this.handleHeartbeat(data);
    });

    // Disconnection handler
    socket.on('disconnect', () => {
      this.handleDisconnect(socket);
    });

    // Error handler
    socket.on('error', (error) => {
      console.error(`[ESP32Manager] Socket error (${socket.id}):`, error);
    });
  }

  /**
   * Handle device registration
   */
  private handleRegister(socket: Socket, data: any): void {
    try {
      const { deviceId, deviceName, initialState, cameraNumber } = data;

      // Validate registration data
      if (!deviceId || !initialState) {
        console.warn(`[ESP32Manager] Invalid registration data from ${socket.id}`);
        socket.emit(SERVER_EVENTS.ERROR, {
          message: 'Invalid registration data. deviceId and initialState are required.',
          type: 'server:error',
          timestamp: Date.now(),
        });
        return;
      }

      // Check if device is already connected with different socket
      const existingSocket = this.esp32Sockets.get(deviceId);
      if (existingSocket && existingSocket.id !== socket.id) {
        console.log(`[ESP32Manager] Device ${deviceId} reconnecting, disconnecting old socket`);
        existingSocket.disconnect();
      }

      // Register device in state manager (with optional camera number for tally)
      const device = this.stateManager.registerDevice(deviceId, deviceName, initialState, cameraNumber);

      // Store socket reference
      this.esp32Sockets.set(deviceId, socket);
      socket.data.deviceId = deviceId;

      // Send acknowledgment to ESP32
      socket.emit(SERVER_EVENTS.ACK, {
        success: true,
        message: 'Device registered successfully',
        type: 'server:ack',
        timestamp: Date.now(),
      });

      // Send initial tally state if device has camera number and MCX-500 is connected
      if (cameraNumber && this.cameraStateProvider?.isConnected()) {
        const cameraState = this.cameraStateProvider.getCurrentState();
        let tallyState: 'none' | 'staging' | 'live' = 'none';

        if (cameraNumber === cameraState.live) {
          tallyState = 'live';
        } else if (cameraNumber === cameraState.staging) {
          tallyState = 'staging';
        }

        // Update state in StateManager
        this.stateManager.updateDeviceState(deviceId, { tallyState });

        // Send initial tally state to ESP32
        socket.emit(SERVER_EVENTS.COMMAND, {
          command: 'set_state',
          payload: { tallyState },
          type: 'server:command',
          timestamp: Date.now(),
        });

        console.log(`[ESP32Manager] Sent initial tally state to ${deviceId}: ${tallyState}`);
      }

      // Broadcast device update to all web clients
      this.io.to('web-clients').emit(SERVER_EVENTS.DEVICE_UPDATE, {
        device: this.stateManager.getDevice(deviceId),
        type: 'server:device_update',
        timestamp: Date.now(),
      });

      console.log(`[ESP32Manager] Device registered: ${deviceId} (${device.name})`);
    } catch (error) {
      console.error(`[ESP32Manager] Error in handleRegister:`, error);
      socket.emit(SERVER_EVENTS.ERROR, {
        message: 'Internal server error during registration',
        type: 'server:error',
        timestamp: Date.now(),
      });
    }
  }

  /**
   * Handle state update from ESP32
   */
  private handleStateUpdate(socket: Socket, data: any): void {
    try {
      const { deviceId, state } = data;

      if (!deviceId || !state) {
        console.warn(`[ESP32Manager] Invalid state update from ${socket.id}`);
        return;
      }

      // Update state in state manager
      const device = this.stateManager.updateDeviceState(deviceId, state);

      if (device) {
        // Broadcast updated device to all web clients
        this.io.to('web-clients').emit(SERVER_EVENTS.DEVICE_UPDATE, {
          device,
          type: 'server:device_update',
          timestamp: Date.now(),
        });

        console.log(`[ESP32Manager] State update from ${deviceId}:`, state);
      }
    } catch (error) {
      console.error(`[ESP32Manager] Error in handleStateUpdate:`, error);
    }
  }

  /**
   * Handle heartbeat from ESP32
   */
  private handleHeartbeat(data: any): void {
    const { deviceId } = data;

    if (!deviceId) {
      console.warn(`[ESP32Manager] Heartbeat without deviceId`);
      return;
    }

    // Update last seen timestamp
    const device = this.stateManager.updateLastSeen(deviceId);

    // Broadcast updated lastSeen to all web clients
    if (device) {
      this.io.to('web-clients').emit(SERVER_EVENTS.DEVICE_UPDATE, {
        device,
        type: 'server:device_update',
        timestamp: Date.now(),
      });
    }
  }

  /**
   * Handle ESP32 disconnection
   */
  private handleDisconnect(socket: Socket): void {
    const deviceId = socket.data.deviceId;

    if (deviceId) {
      // Mark device as offline
      const device = this.stateManager.markDeviceOffline(deviceId);

      // Remove socket reference
      this.esp32Sockets.delete(deviceId);

      // Broadcast offline status to web clients
      if (device) {
        this.io.to('web-clients').emit(SERVER_EVENTS.DEVICE_UPDATE, {
          device,
          type: 'server:device_update',
          timestamp: Date.now(),
        });
      }

      console.log(`[ESP32Manager] Device disconnected: ${deviceId}`);
    } else {
      console.log(`[ESP32Manager] Unregistered socket disconnected: ${socket.id}`);
    }
  }

  /**
   * Send command to specific ESP32 device
   */
  sendCommandToDevice(deviceId: string, command: string, payload: any): boolean {
    const socket = this.esp32Sockets.get(deviceId);

    if (!socket || !socket.connected) {
      console.warn(`[ESP32Manager] Cannot send command to ${deviceId}: device not connected`);
      return false;
    }

    socket.emit(SERVER_EVENTS.COMMAND, {
      command,
      payload,
      type: 'server:command',
      timestamp: Date.now(),
    });

    console.log(`[ESP32Manager] Command sent to ${deviceId}:`, command, payload);
    return true;
  }

  /**
   * Get count of connected ESP32 devices
   */
  getConnectedDeviceCount(): number {
    return this.esp32Sockets.size;
  }
}
