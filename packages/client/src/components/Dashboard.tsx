import { useState, useEffect } from 'react';
import { useWebSocket } from '../hooks/useWebSocket';
import { ESP32Device } from '@tally/shared';

function formatRelativeTime(timestamp: number): string {
  const seconds = Math.floor((Date.now() - timestamp) / 1000);
  if (seconds < 5) return 'now';
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ago`;
}

interface DeviceCardProps {
  device: ESP32Device;
  onCameraChange: (deviceId: string, cameraNumber: number | null) => void;
}

function DeviceCard({ device, onCameraChange }: DeviceCardProps) {
  const [cameraInput, setCameraInput] = useState(device.cameraNumber?.toString() || '');
  const [lastSeen, setLastSeen] = useState(formatRelativeTime(device.lastSeen));

  useEffect(() => {
    setCameraInput(device.cameraNumber?.toString() || '');
  }, [device.cameraNumber]);

  useEffect(() => {
    const interval = setInterval(() => {
      setLastSeen(formatRelativeTime(device.lastSeen));
    }, 1000);
    return () => clearInterval(interval);
  }, [device.lastSeen]);

  const handleCameraSubmit = () => {
    const num = parseInt(cameraInput, 10);
    if (cameraInput === '') {
      onCameraChange(device.id, null);
    } else if (!isNaN(num) && num >= 1 && num <= 5) {
      onCameraChange(device.id, num);
    }
  };

  const isOnline = device.status === 'online';
  const tallyState = device.state?.tallyState || 'none';

  return (
    <div className={`device-card ${isOnline ? 'online' : 'offline'}`}>
      {/* Tally Light Bar */}
      <div className={`tally-bar ${tallyState}`}>
        <span className="tally-label">
          {tallyState === 'live' ? 'LIVE' : tallyState === 'staging' ? 'PREVIEW' : 'STANDBY'}
        </span>
      </div>

      <div className="device-content">
        {/* Device Name */}
        <div className="device-header">
          <span className="device-name">{device.name}</span>
          <span className={`status-dot ${isOnline ? 'online' : 'offline'}`} />
        </div>

        {/* Device ID */}
        <div className="device-id">{device.id}</div>

        {/* Info Grid */}
        <div className="info-grid">
          <div className="info-item">
            <span className="info-label">STATUS</span>
            <span className={`info-value ${isOnline ? 'online' : 'offline'}`}>
              {isOnline ? 'ONLINE' : 'OFFLINE'}
            </span>
          </div>

          <div className="info-item">
            <span className="info-label">HEARTBEAT</span>
            <span className="info-value heartbeat">
              {isOnline && <span className="pulse-dot" />}
              {lastSeen}
            </span>
          </div>

          <div className="info-item">
            <span className="info-label">TALLY</span>
            <span className={`info-value tally-state ${tallyState}`}>
              {tallyState.toUpperCase()}
            </span>
          </div>

          <div className="info-item">
            <span className="info-label">CAMERA</span>
            <div className="camera-control">
              <input
                type="text"
                className="camera-input"
                value={cameraInput}
                onChange={(e) => setCameraInput(e.target.value)}
                onBlur={handleCameraSubmit}
                onKeyDown={(e) => e.key === 'Enter' && handleCameraSubmit()}
                placeholder="--"
                maxLength={1}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function Dashboard() {
  const { isConnected, devices, mcx500, setCameraNumber } = useWebSocket();

  return (
    <div className="dashboard">
      {/* Header */}
      <header className="header">
        <div className="header-left">
          <h1 className="title">TALLY CONTROL</h1>
          <span className="subtitle">MCX-500 Integration</span>
        </div>

        <div className="header-right">
          {/* Server Status */}
          <div className={`status-block ${isConnected ? 'connected' : 'disconnected'}`}>
            <span className="status-indicator" />
            <div className="status-info">
              <span className="status-label">SERVER</span>
              <span className="status-value">{isConnected ? 'ONLINE' : 'OFFLINE'}</span>
            </div>
          </div>

          {/* MCX-500 Status */}
          <div className={`status-block ${mcx500.connected ? 'connected' : 'disconnected'}`}>
            <span className="status-indicator" />
            <div className="status-info">
              <span className="status-label">MCX-500</span>
              <span className="status-value">
                {mcx500.connected ? 'CONNECTED' : 'DISCONNECTED'}
              </span>
            </div>
          </div>

          {/* Live Camera Display */}
          {mcx500.connected && (
            <div className="camera-display">
              <div className="cam-block live">
                <span className="cam-label">PGM</span>
                <span className="cam-number">{mcx500.live ?? '-'}</span>
              </div>
              <div className="cam-block preview">
                <span className="cam-label">PVW</span>
                <span className="cam-number">{mcx500.staging ?? '-'}</span>
              </div>
            </div>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main className="main">
        {devices.length === 0 ? (
          <div className="empty-state">
            <div className="empty-icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                <rect x="2" y="6" width="20" height="12" rx="2" />
                <circle cx="12" cy="12" r="2" />
                <path d="M6 10h.01M6 14h.01M18 10h.01M18 14h.01" strokeWidth="2" strokeLinecap="round" />
              </svg>
            </div>
            <h2>No Devices Connected</h2>
            <p>ESP32 devices will appear here when they connect to the server.</p>
          </div>
        ) : (
          <div className="device-grid">
            {devices.map((device) => (
              <DeviceCard
                key={device.id}
                device={device}
                onCameraChange={setCameraNumber}
              />
            ))}
          </div>
        )}
      </main>

      {/* Footer */}
      <footer className="footer">
        <span>{devices.length} device{devices.length !== 1 ? 's' : ''}</span>
        <span className="separator">|</span>
        <span>{devices.filter(d => d.status === 'online').length} online</span>
      </footer>
    </div>
  );
}
