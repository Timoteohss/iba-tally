import React, { useState, useEffect } from 'react';
import { ESP32Device, TallyState } from '@tally/shared';

interface ESP32CardProps {
  device: ESP32Device;
  onControl: (action: string, payload?: any) => void;
  onSetCameraNumber: (cameraNumber: number | null) => void;
}

export const ESP32Card: React.FC<ESP32CardProps> = ({ device, onControl, onSetCameraNumber }) => {
  const [relativeTime, setRelativeTime] = useState<string>('');
  const [cameraInput, setCameraInput] = useState<string>(device.cameraNumber?.toString() ?? '');

  const handleToggle = () => {
    onControl('set_state', { enabled: !device.state.enabled });
  };

  const handleValueChange = (value: number) => {
    onControl('set_state', { value });
  };

  const handleModeChange = (mode: 'auto' | 'manual') => {
    onControl('set_state', { mode });
  };

  const handleTallyChange = (tallyState: TallyState) => {
    onControl('set_state', { tallyState });
  };

  const handleCameraNumberChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setCameraInput(e.target.value);
  };

  const handleCameraNumberBlur = () => {
    const num = parseInt(cameraInput, 10);
    if (cameraInput === '' || isNaN(num)) {
      onSetCameraNumber(null);
      setCameraInput('');
    } else if (num >= 1) {
      onSetCameraNumber(num);
    } else {
      setCameraInput(device.cameraNumber?.toString() ?? '');
    }
  };

  const handleCameraNumberKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      handleCameraNumberBlur();
    }
  };

  const formatTimestamp = (timestamp: number): string => {
    const date = new Date(timestamp);
    return date.toLocaleTimeString();
  };

  const getRelativeTime = (timestamp: number): string => {
    const seconds = Math.floor((Date.now() - timestamp) / 1000);

    if (seconds < 5) return 'just now';
    if (seconds < 60) return `${seconds}s ago`;

    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m ago`;

    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h ago`;

    const days = Math.floor(hours / 24);
    return `${days}d ago`;
  };

  // Update relative time every second
  useEffect(() => {
    const updateTime = () => {
      setRelativeTime(getRelativeTime(device.lastSeen));
    };

    updateTime(); // Initial update
    const interval = setInterval(updateTime, 1000);

    return () => clearInterval(interval);
  }, [device.lastSeen]);

  // Sync camera input when device.cameraNumber changes from server
  useEffect(() => {
    setCameraInput(device.cameraNumber?.toString() ?? '');
  }, [device.cameraNumber]);

  const isOffline = device.status === 'offline';

  return (
    <div className={`esp32-card ${isOffline ? 'offline' : 'online'}`}>
      <div className="card-header">
        <h3 className="device-name">{device.name}</h3>
        <span className={`status-badge ${device.status}`}>
          {device.status}
        </span>
      </div>

      <div className="card-body">
        <div className="info-section">
          <div className="info-row">
            <span className="info-label">ID:</span>
            <span className="info-value">{device.id}</span>
          </div>
          <div className="info-row">
            <span className="info-label">Last Seen:</span>
            <span className="info-value last-seen">
              {relativeTime}
              <span className="heartbeat-indicator">💓</span>
            </span>
          </div>
          <div className="info-row">
            <span className="info-label">Connected:</span>
            <span className="info-value">{formatTimestamp(device.connectedAt)}</span>
          </div>
          <div className="info-row">
            <span className="info-label">Camera #:</span>
            <input
              type="number"
              min="1"
              placeholder="—"
              value={cameraInput}
              onChange={handleCameraNumberChange}
              onBlur={handleCameraNumberBlur}
              onKeyDown={handleCameraNumberKeyDown}
              className="camera-input"
            />
          </div>
        </div>

        <div className="control-section">
          <div className="control-group">
            <label className="toggle-label">
              <input
                type="checkbox"
                checked={device.state.enabled}
                onChange={handleToggle}
                disabled={isOffline}
                className="toggle-input"
              />
              <span className="toggle-text">
                {device.state.enabled ? 'Enabled' : 'Disabled'}
              </span>
            </label>
          </div>

          <div className="control-group">
            <label className="control-label">
              Value: <strong>{device.state.value}</strong>
            </label>
            <input
              type="range"
              min="0"
              max="100"
              value={device.state.value}
              onChange={(e) => handleValueChange(Number(e.target.value))}
              disabled={isOffline}
              className="slider"
            />
            <div className="range-labels">
              <span>0</span>
              <span>100</span>
            </div>
          </div>

          <div className="control-group">
            <label className="control-label">Mode:</label>
            <select
              value={device.state.mode}
              onChange={(e) => handleModeChange(e.target.value as 'auto' | 'manual')}
              disabled={isOffline}
              className="mode-select"
            >
              <option value="manual">Manual</option>
              <option value="auto">Auto</option>
            </select>
          </div>

          <div className="control-group">
            <label className="control-label">Tally State:</label>
            <div className="tally-buttons">
              <button
                className={`tally-btn tally-none ${device.state.tallyState === 'none' ? 'active' : ''}`}
                onClick={() => handleTallyChange('none')}
                disabled={isOffline}
              >
                None
              </button>
              <button
                className={`tally-btn tally-staging ${device.state.tallyState === 'staging' ? 'active' : ''}`}
                onClick={() => handleTallyChange('staging')}
                disabled={isOffline}
              >
                Staging
              </button>
              <button
                className={`tally-btn tally-live ${device.state.tallyState === 'live' ? 'active' : ''}`}
                onClick={() => handleTallyChange('live')}
                disabled={isOffline}
              >
                Live
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
