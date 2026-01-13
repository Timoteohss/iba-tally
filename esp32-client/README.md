# ESP32 Client Example

This directory contains example Arduino/PlatformIO code for connecting ESP32 boards to the Tally server.

## Hardware Requirements

- ESP32 development board (any variant)
- USB cable for programming
- WiFi network

## Software Requirements

### Option 1: Arduino IDE
1. Install Arduino IDE from https://www.arduino.cc/en/software
2. Add ESP32 board support:
   - Go to File → Preferences
   - Add to "Additional Board Manager URLs":
     ```
     https://raw.githubusercontent.com/espressif/arduino-esp32/gh-pages/package_esp32_index.json
     ```
   - Go to Tools → Board → Boards Manager
   - Search for "esp32" and install "esp32 by Espressif Systems"

3. Install required libraries:
   - Go to Sketch → Include Library → Manage Libraries
   - Install "SocketIoClient" by Markus Sattler
   - Install "ArduinoJson" by Benoit Blanchon (v6.x)

### Option 2: PlatformIO
1. Install Visual Studio Code
2. Install PlatformIO extension
3. Open this folder as a PlatformIO project
4. Dependencies will be installed automatically

## Configuration

Edit `main.cpp` and update:

```cpp
const char* ssid = "YOUR_WIFI_SSID";
const char* password = "YOUR_WIFI_PASSWORD";
const char* serverAddress = "192.168.1.100";  // Your server IP
```

## Uploading

### Arduino IDE
1. Select your ESP32 board: Tools → Board → ESP32 Arduino → ESP32 Dev Module
2. Select the correct port: Tools → Port
3. Click Upload button

### PlatformIO
1. Click "Upload" button in PlatformIO toolbar
2. Or run: `pio run --target upload`

## Monitoring

### Arduino IDE
- Tools → Serial Monitor
- Set baud rate to 115200

### PlatformIO
- Click "Serial Monitor" button
- Or run: `pio device monitor`

## Customization

The example code includes:
- Device registration with MAC address as ID
- State synchronization (enabled, value, mode)
- Heartbeat every 10 seconds
- Command handling from server
- Auto-reconnection

Modify the `DeviceState` struct and `applyState()` function to control your specific hardware (LEDs, sensors, relays, etc.).

## Troubleshooting

**Can't connect to WiFi:**
- Check SSID and password
- Ensure 2.4GHz WiFi (ESP32 doesn't support 5GHz)

**Can't connect to server:**
- Verify server IP address
- Check that server is running
- Ensure ESP32 and server are on same network
- Check firewall settings

**Device appears offline in UI:**
- Check serial monitor for errors
- Verify heartbeat messages are being sent
- Ensure device is registered successfully
