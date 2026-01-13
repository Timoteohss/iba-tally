import { ESP32Device, ESP32State } from '@tally/shared';

export class StateManager {
  private devices: Map<string, ESP32Device>;
  private heartbeatTimeouts: Map<string, NodeJS.Timeout>;
  private readonly HEARTBEAT_TIMEOUT = 30000; // 30 seconds

  constructor() {
    this.devices = new Map();
    this.heartbeatTimeouts = new Map();
  }

  /**
   * Register a new ESP32 device
   */
  registerDevice(deviceId: string, name: string, initialState: ESP32State, cameraNumber?: number): ESP32Device {
    const device: ESP32Device = {
      id: deviceId,
      name: name || `ESP32-${deviceId.slice(-4)}`,
      status: 'online',
      lastSeen: Date.now(),
      connectedAt: Date.now(),
      state: initialState,
      cameraNumber: cameraNumber,
    };

    this.devices.set(deviceId, device);
    this.resetHeartbeatTimeout(deviceId);

    console.log(`[StateManager] Device registered: ${deviceId} (${device.name})${cameraNumber ? ` - Camera ${cameraNumber}` : ''}`);
    return device;
  }

  /**
   * Update device state with partial state object
   */
  updateDeviceState(deviceId: string, partialState: Partial<ESP32State>): ESP32Device | null {
    const device = this.devices.get(deviceId);
    if (!device) {
      console.warn(`[StateManager] Attempted to update unknown device: ${deviceId}`);
      return null;
    }

    device.state = { ...device.state, ...partialState };
    device.lastSeen = Date.now();
    device.status = 'online';
    this.resetHeartbeatTimeout(deviceId);

    console.log(`[StateManager] Device state updated: ${deviceId}`, partialState);
    return device;
  }

  /**
   * Update last seen timestamp (for heartbeat)
   */
  updateLastSeen(deviceId: string): ESP32Device | null {
    const device = this.devices.get(deviceId);
    if (device) {
      device.lastSeen = Date.now();
      device.status = 'online';
      this.resetHeartbeatTimeout(deviceId);
      return device;
    }
    return null;
  }

  /**
   * Mark device as offline
   */
  markDeviceOffline(deviceId: string): ESP32Device | null {
    const device = this.devices.get(deviceId);
    if (device) {
      device.status = 'offline';
      console.log(`[StateManager] Device marked offline: ${deviceId}`);
      return device;
    }
    this.clearHeartbeatTimeout(deviceId);
    return null;
  }

  /**
   * Remove device from state
   */
  removeDevice(deviceId: string): void {
    this.devices.delete(deviceId);
    this.clearHeartbeatTimeout(deviceId);
    console.log(`[StateManager] Device removed: ${deviceId}`);
  }

  /**
   * Get device by ID
   */
  getDevice(deviceId: string): ESP32Device | undefined {
    return this.devices.get(deviceId);
  }

  /**
   * Get all devices
   */
  getAllDevices(): ESP32Device[] {
    return Array.from(this.devices.values());
  }

  /**
   * Get device count
   */
  getDeviceCount(): number {
    return this.devices.size;
  }

  /**
   * Get online device count
   */
  getOnlineDeviceCount(): number {
    return Array.from(this.devices.values()).filter((d) => d.status === 'online').length;
  }

  /**
   * Set camera number for a device
   */
  setCameraNumber(deviceId: string, cameraNumber: number | undefined): ESP32Device | null {
    const device = this.devices.get(deviceId);
    if (!device) {
      console.warn(`[StateManager] Attempted to set camera for unknown device: ${deviceId}`);
      return null;
    }

    device.cameraNumber = cameraNumber;
    console.log(`[StateManager] Device ${deviceId} assigned to camera ${cameraNumber ?? 'none'}`);
    return device;
  }

  /**
   * Get device by camera number
   */
  getDeviceByCameraNumber(cameraNumber: number): ESP32Device | undefined {
    return Array.from(this.devices.values()).find((d) => d.cameraNumber === cameraNumber);
  }

  /**
   * Get all devices assigned to a camera number
   */
  getDevicesByCameraNumber(cameraNumber: number): ESP32Device[] {
    return Array.from(this.devices.values()).filter((d) => d.cameraNumber === cameraNumber);
  }

  /**
   * Reset heartbeat timeout for a device
   */
  private resetHeartbeatTimeout(deviceId: string): void {
    this.clearHeartbeatTimeout(deviceId);

    const timeout = setTimeout(() => {
      console.log(`[StateManager] Heartbeat timeout for device: ${deviceId}`);
      this.markDeviceOffline(deviceId);
    }, this.HEARTBEAT_TIMEOUT);

    this.heartbeatTimeouts.set(deviceId, timeout);
  }

  /**
   * Clear heartbeat timeout for a device
   */
  private clearHeartbeatTimeout(deviceId: string): void {
    const timeout = this.heartbeatTimeouts.get(deviceId);
    if (timeout) {
      clearTimeout(timeout);
      this.heartbeatTimeouts.delete(deviceId);
    }
  }
}
