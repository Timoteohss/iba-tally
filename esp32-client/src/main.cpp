/*
 * Tally ESP32 Client
 *
 * This example demonstrates how to connect an ESP32 to the Tally server
 * using WebSocket (Socket.IO) for real-time bidirectional communication.
 *
 * Features:
 * - Auto device registration
 * - State synchronization
 * - Heartbeat monitoring
 * - Command handling
 * - Auto-reconnection
 */

#include <Arduino.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <SocketIOclient.h>
#include <ArduinoJson.h>

// ============================================
// Configuration - UPDATE THESE VALUES
// ============================================

const char* ssid = "Voluntários";
const char* password = "Ef32021s2";
const char* serverAddress = "192.168.18.31";  // Your server IP address
const uint16_t serverPort = 3000;

// Optional: Custom device name
const char* customDeviceName = "Camera #1";

// Camera number for tally integration (1-4, or 0 for no tally)
// When the MCX-500 switches to this camera, this device will receive tally updates
const int cameraNumber = 1;

// GPIO pins (customize based on your setup)
const int LED_PIN = 2;  // Built-in LED on most ESP32 boards

// ============================================
// Tally State Enum
// ============================================

enum TallyState {
  TALLY_NONE,     // LED off
  TALLY_STAGING,  // LED blinking (500ms interval)
  TALLY_LIVE      // LED on solid
};

// ============================================
// Device State Structure
// ============================================

struct DeviceState {
  bool enabled = false;
  int value = 0;           // 0-100 range
  String mode = "manual";  // "manual" or "auto"
  TallyState tallyState = TALLY_NONE;
};

// ============================================
// Global Variables
// ============================================

SocketIOclient socketIO;
String deviceId;
String deviceName;
DeviceState currentState;

unsigned long lastHeartbeat = 0;
unsigned long lastStatusLog = 0;
unsigned long lastHealthCheck = 0;
unsigned long lastLedToggle = 0;
const unsigned long heartbeatInterval = 10000; // 10 seconds
const unsigned long statusLogInterval = 5000;  // 5 seconds
const unsigned long healthCheckInterval = 10000; // 10 seconds
const unsigned long reconnectDelay = 5000;     // 5 seconds
const unsigned long stagingBlinkInterval = 500; // 500ms blink for staging

bool isRegistered = false;
bool serverHealthy = false;
bool socketIOInitialized = false;
bool ledState = false;  // Current LED state for blinking
unsigned long connectionAttempts = 0;

// ============================================
// Function Prototypes
// ============================================

void connectWiFi();
bool checkServerHealth();
void initSocketIO();
void socketIOEvent(socketIOmessageType_t type, uint8_t* payload, size_t length);
void registerDevice();
void sendStateUpdate();
void sendHeartbeat();
void handleServerEvent(uint8_t* payload, size_t length);
void applyState();
void updateTallyLed();
TallyState stringToTallyState(const String& state);
String tallyStateToString(TallyState state);

// ============================================
// Setup Function
// ============================================

void setup() {
  Serial.begin(115200);
  delay(1000);

  Serial.println("\n\n================================");
  Serial.println("Tally ESP32 Client");
  Serial.println("================================\n");

  // Initialize GPIO
  pinMode(LED_PIN, OUTPUT);
  digitalWrite(LED_PIN, LOW);

  // Get MAC address as device ID
  uint8_t mac[6];
  esp_read_mac(mac, ESP_MAC_WIFI_STA);
  deviceId = String(mac[0], HEX) + String(mac[1], HEX) +
             String(mac[2], HEX) + String(mac[3], HEX) +
             String(mac[4], HEX) + String(mac[5], HEX);
  deviceId.toUpperCase();

  deviceName = customDeviceName;

  Serial.println("Device ID: " + deviceId);
  Serial.println("Device Name: " + deviceName);
  Serial.println();

  // Connect to WiFi
  connectWiFi();

  // Check server health before connecting
  Serial.println("[Setup] Checking server health...");
  serverHealthy = checkServerHealth();

  if (serverHealthy) {
    initSocketIO();
  } else {
    Serial.println("[Setup] Server not healthy, will retry in loop");
  }

  Serial.println("Setup complete\n");
}

// ============================================
// Main Loop
// ============================================

void loop() {
  unsigned long now = millis();

  // If server not healthy, periodically check health
  if (!serverHealthy && (now - lastHealthCheck > healthCheckInterval)) {
    Serial.println("[Loop] Checking server health...");
    serverHealthy = checkServerHealth();
    lastHealthCheck = now;

    if (serverHealthy && !socketIOInitialized) {
      initSocketIO();
    }
  }

  // Only run Socket.IO loop if initialized
  if (socketIOInitialized) {
    socketIO.loop();
  }

  // Log connection status periodically
  if (now - lastStatusLog > statusLogInterval) {
    Serial.println("--- Status ---");
    Serial.printf("  Uptime: %lu ms\n", now);
    Serial.printf("  WiFi: %s (status=%d, RSSI=%d dBm)\n",
      WiFi.status() == WL_CONNECTED ? "Connected" : "Disconnected",
      WiFi.status(), WiFi.RSSI());
    Serial.printf("  Server healthy: %s\n", serverHealthy ? "YES" : "NO");
    Serial.printf("  Socket.IO initialized: %s\n", socketIOInitialized ? "YES" : "NO");
    Serial.printf("  Socket.IO registered: %s\n", isRegistered ? "YES" : "NO");
    Serial.printf("  Tally state: %s\n", tallyStateToString(currentState.tallyState).c_str());
    Serial.printf("  Free heap: %u bytes\n", ESP.getFreeHeap());
    Serial.println("--------------");
    lastStatusLog = now;
  }

  // Send heartbeat periodically
  if (isRegistered && (now - lastHeartbeat > heartbeatInterval)) {
    sendHeartbeat();
    lastHeartbeat = now;
  }

  // Update tally LED based on current state
  updateTallyLed();

  delay(10);
}

// ============================================
// WiFi Functions
// ============================================

void connectWiFi() {
  Serial.print("Connecting to WiFi: ");
  Serial.println(ssid);

  WiFi.begin(ssid, password);

  int attempts = 0;
  while (WiFi.status() != WL_CONNECTED && attempts < 30) {
    delay(500);
    Serial.print(".");
    attempts++;
  }

  if (WiFi.status() == WL_CONNECTED) {
    Serial.println("\n✓ WiFi connected");
    Serial.print("IP Address: ");
    Serial.println(WiFi.localIP());
    Serial.print("Signal Strength: ");
    Serial.print(WiFi.RSSI());
    Serial.println(" dBm\n");
  } else {
    Serial.println("\n✗ WiFi connection failed");
    Serial.println("Restarting in 5 seconds...");
    delay(5000);
    ESP.restart();
  }
}

// ============================================
// Server Health Check
// ============================================

bool checkServerHealth() {
  HTTPClient http;
  String healthUrl = String("http://") + serverAddress + ":" + serverPort + "/health";

  Serial.printf("[Health] Checking: %s\n", healthUrl.c_str());

  http.begin(healthUrl);
  http.setTimeout(5000); // 5 second timeout

  int httpCode = http.GET();

  if (httpCode == HTTP_CODE_OK) {
    String payload = http.getString();
    Serial.println("[Health] Server response: " + payload);

    // Parse JSON response
    DynamicJsonDocument doc(512);
    DeserializationError error = deserializeJson(doc, payload);

    if (!error) {
      const char* status = doc["status"];
      if (status && strcmp(status, "ok") == 0) {
        Serial.println("[Health] ✓ Server is healthy");
        http.end();
        return true;
      }
    }

    Serial.println("[Health] ✗ Server response invalid");
  } else if (httpCode < 0) {
    Serial.printf("[Health] ✗ Connection failed: %s\n", http.errorToString(httpCode).c_str());
  } else {
    Serial.printf("[Health] ✗ HTTP error: %d\n", httpCode);
  }

  http.end();
  return false;
}

// ============================================
// Socket.IO Initialization
// ============================================

void initSocketIO() {
  if (socketIOInitialized) {
    Serial.println("[SocketIO] Already initialized");
    return;
  }

  Serial.println("[SocketIO] Initializing...");
  Serial.printf("[SocketIO] Target: %s:%d\n", serverAddress, serverPort);

  // Connect to Socket.IO server
  // Using EIO=4 for Socket.IO v4 compatibility
  socketIO.begin(serverAddress, serverPort, "/socket.io/?EIO=4", "arduino");
  socketIO.onEvent(socketIOEvent);
  socketIO.setReconnectInterval(5000);

  socketIOInitialized = true;
  Serial.println("[SocketIO] ✓ Initialized");
}

// ============================================
// Socket.IO Event Handler
// ============================================

void socketIOEvent(socketIOmessageType_t type, uint8_t * payload, size_t length) {
  Serial.printf("[Socket.IO] Event type: %d, length: %u\n", type, length);

  switch(type) {
    case sIOtype_DISCONNECT:
      Serial.println("[Socket.IO] === DISCONNECTED ===");
      Serial.printf("[Socket.IO] Payload: %s\n", payload ? (char*)payload : "(null)");
      Serial.printf("[Socket.IO] WiFi status: %d (3=connected)\n", WiFi.status());
      Serial.printf("[Socket.IO] WiFi RSSI: %d dBm\n", WiFi.RSSI());
      isRegistered = false;
      break;

    case sIOtype_CONNECT:
      Serial.println("[Socket.IO] === CONNECTED ===");
      Serial.printf("[Socket.IO] URL: %s\n", payload ? (char*)payload : "(null)");
      Serial.printf("[Socket.IO] Server: %s:%d\n", serverAddress, serverPort);

      // Socket.IO v3/v4 requires manual namespace join (no auto-join)
      // Send CONNECT packet to join default namespace "/"
      Serial.println("[Socket.IO] Joining default namespace...");
      socketIO.send(sIOtype_CONNECT, "/");

      // Now register the device
      registerDevice();
      break;

    case sIOtype_EVENT:
      Serial.printf("[Socket.IO] Event payload: %.*s\n", length, payload);
      handleServerEvent(payload, length);
      break;

    case sIOtype_ACK:
      Serial.printf("[Socket.IO] ACK payload: %.*s\n", length, payload);
      break;

    case sIOtype_ERROR:
      Serial.println("[Socket.IO] === ERROR ===");
      Serial.printf("[Socket.IO] Error payload: %s\n", payload ? (char*)payload : "(null)");
      Serial.printf("[Socket.IO] Error length: %u\n", length);
      break;

    case sIOtype_BINARY_EVENT:
      Serial.println("[Socket.IO] Binary event received (not handled)");
      break;

    case sIOtype_BINARY_ACK:
      Serial.println("[Socket.IO] Binary ACK received (not handled)");
      break;

    default:
      Serial.printf("[Socket.IO] Unknown event type: %d\n", type);
      break;
  }
}

// ============================================
// Device Registration
// ============================================

void registerDevice() {
  DynamicJsonDocument doc(1024);
  JsonArray array = doc.to<JsonArray>();

  // Event name
  array.add("esp32:register");

  // Event data
  JsonObject data = array.createNestedObject();
  data["deviceId"] = deviceId;
  data["deviceName"] = deviceName;

  // Include camera number for tally integration
  // This tells the server which MCX-500 camera this device represents
  if (cameraNumber > 0) {
    data["cameraNumber"] = cameraNumber;
  }

  JsonObject initialState = data.createNestedObject("initialState");
  initialState["enabled"] = currentState.enabled;
  initialState["value"] = currentState.value;
  initialState["mode"] = currentState.mode;
  initialState["tallyState"] = tallyStateToString(currentState.tallyState);

  // Serialize and send
  String output;
  serializeJson(doc, output);
  socketIO.sendEVENT(output);

  Serial.println("[Registration] Sent registration request");
  Serial.println("Data: " + output);
}

// ============================================
// State Management
// ============================================

void sendStateUpdate() {
  if (!isRegistered) return;

  DynamicJsonDocument doc(512);
  JsonArray array = doc.to<JsonArray>();

  array.add("esp32:state_update");

  JsonObject data = array.createNestedObject();
  data["deviceId"] = deviceId;

  JsonObject state = data.createNestedObject("state");
  state["enabled"] = currentState.enabled;
  state["value"] = currentState.value;
  state["mode"] = currentState.mode;
  state["tallyState"] = tallyStateToString(currentState.tallyState);

  String output;
  serializeJson(doc, output);
  socketIO.sendEVENT(output);

  Serial.println("[State] Update sent: " + output);
}

void sendHeartbeat() {
  DynamicJsonDocument doc(256);
  JsonArray array = doc.to<JsonArray>();

  array.add("esp32:heartbeat");

  JsonObject data = array.createNestedObject();
  data["deviceId"] = deviceId;

  String output;
  serializeJson(doc, output);
  socketIO.sendEVENT(output);

  Serial.println("[Heartbeat] Sent");
}

// ============================================
// Server Event Handling
// ============================================

void handleServerEvent(uint8_t * payload, size_t length) {
  DynamicJsonDocument doc(1024);
  DeserializationError error = deserializeJson(doc, payload, length);

  if (error) {
    Serial.print("[Event] JSON parse error: ");
    Serial.println(error.c_str());
    return;
  }

  String eventName = doc[0];
  JsonObject data = doc[1];

  Serial.println("[Event] Received: " + eventName);

  if (eventName == "server:ack") {
    bool success = data["success"];
    String message = data["message"] | "";

    if (success) {
      Serial.println("[ACK] " + message);
      if (message.indexOf("registered") >= 0) {
        isRegistered = true;
        Serial.println("✓ Device registered successfully");
      }
    } else {
      Serial.println("[ACK] Failed: " + message);
    }
  }
  else if (eventName == "server:command") {
    String command = data["command"];
    JsonObject payload = data["payload"];

    Serial.println("[Command] Received: " + command);

    if (command == "set_state") {
      // Update state from server command
      if (payload.containsKey("enabled")) {
        currentState.enabled = payload["enabled"];
      }
      if (payload.containsKey("value")) {
        currentState.value = payload["value"];
      }
      if (payload.containsKey("mode")) {
        currentState.mode = payload["mode"].as<String>();
      }
      if (payload.containsKey("tallyState")) {
        String tallyStr = payload["tallyState"].as<String>();
        currentState.tallyState = stringToTallyState(tallyStr);
        Serial.printf("[Command] Tally state changed to: %s\n", tallyStr.c_str());
      }

      // Apply changes to hardware
      applyState();

      // Send confirmation back to server
      sendStateUpdate();

      Serial.println("[Command] State updated");
    }
    else if (command == "ping") {
      Serial.println("[Command] Ping received");
      sendStateUpdate();
    }
    else if (command == "restart") {
      Serial.println("[Command] Restart requested");
      delay(1000);
      ESP.restart();
    }
  }
  else if (eventName == "server:error") {
    String message = data["message"] | "Unknown error";
    Serial.println("[Error] " + message);
  }
}

// ============================================
// Hardware Control
// ============================================

void applyState() {
  Serial.println("[Hardware] Applying state changes");
  Serial.print("  Enabled: ");
  Serial.println(currentState.enabled ? "YES" : "NO");
  Serial.print("  Value: ");
  Serial.println(currentState.value);
  Serial.print("  Mode: ");
  Serial.println(currentState.mode);
  Serial.print("  Tally: ");
  Serial.println(tallyStateToString(currentState.tallyState));

  // LED is now controlled by tally state in updateTallyLed()
  // The state is applied immediately by the tally LED handler
}

// ============================================
// Tally LED Control
// ============================================

void updateTallyLed() {
  unsigned long now = millis();

  switch (currentState.tallyState) {
    case TALLY_NONE:
      // LED off
      digitalWrite(LED_PIN, LOW);
      ledState = false;
      break;

    case TALLY_STAGING:
      // Blink LED every 500ms
      if (now - lastLedToggle >= stagingBlinkInterval) {
        ledState = !ledState;
        digitalWrite(LED_PIN, ledState ? HIGH : LOW);
        lastLedToggle = now;
      }
      break;

    case TALLY_LIVE:
      // LED solid on
      digitalWrite(LED_PIN, HIGH);
      ledState = true;
      break;
  }
}

// ============================================
// Tally State Helpers
// ============================================

TallyState stringToTallyState(const String& state) {
  if (state == "staging") return TALLY_STAGING;
  if (state == "live") return TALLY_LIVE;
  return TALLY_NONE;
}

String tallyStateToString(TallyState state) {
  switch (state) {
    case TALLY_STAGING: return "staging";
    case TALLY_LIVE: return "live";
    default: return "none";
  }
}
