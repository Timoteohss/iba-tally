/**
 * MCX-500 Remote Controller Script
 *
 * This script allows programmatic control of the Sony MCX-500 video switcher
 * via its WebSocket API.
 *
 * PROTOCOL DETAILS:
 * - WebSocket URL: ws://192.168.18.93/linear
 * - Encoding: MessagePack (msgpack)
 * - Protocol Type: "linear" (Sony proprietary)
 *
 * BUTTON IDs:
 *
 * VIDEO INPUT SELECT - Row A (Program/Live - what is currently being broadcast):
 *   0x10000001 = Input 1
 *   0x10000002 = Input 2
 *   0x10000003 = Input 3
 *   0x10000004 = Input 4
 *   0x10000005 = INT (Internal)
 *
 * VIDEO INPUT SELECT - Row B (Preview/Staging - next source ready to go live):
 *   0x10000011 = Input 1
 *   0x10000012 = Input 2
 *   0x10000013 = Input 3
 *   0x10000014 = Input 4
 *   0x10000015 = INT (Internal)
 *
 * TRANSITION CONTROLS:
 *   0x10000100 = BKGD (Background)
 *   0x10000200 = EFFECT
 *   0x10002000 = CUT (Instant cut transition)
 *   0x10001000 = AUTO TRANS (Automatic transition with mix/dissolve)
 *
 * OTHER CONTROLS:
 *   0x40000002 = RECORDING
 *   0x40000003 = STREAMING
 *   0x10000300 = ASSIGN
 *
 * MESSAGE FORMAT:
 *   { name: 'SCAN_BUTTON', data: [buttonId, action] }
 *   - action 1 = button down (press)
 *   - action 2 = button up (release)
 */

// Button ID constants
const MCX500_BUTTONS = {
  // Row A - Program/Live (cameras that are currently ON AIR)
  A: {
    INPUT_1: '0x10000001',
    INPUT_2: '0x10000002',
    INPUT_3: '0x10000003',
    INPUT_4: '0x10000004',
    INT: '0x10000005'
  },

  // Row B - Preview/Staging (cameras ready to go live)
  B: {
    INPUT_1: '0x10000011',
    INPUT_2: '0x10000012',
    INPUT_3: '0x10000013',
    INPUT_4: '0x10000014',
    INT: '0x10000015'
  },

  // Transition controls
  TRANSITION: {
    BKGD: '0x10000100',
    EFFECT: '0x10000200',
    CUT: '0x10002000',
    AUTO_TRANS: '0x10001000'
  },

  // Recording/Streaming
  RECORDING: '0x40000002',
  STREAMING: '0x40000003',
  ASSIGN: '0x10000300'
};

/**
 * Browser-based controller (run in the MCX-500 web interface console)
 * This uses the existing WebSocket connection from the web UI
 */
class MCX500BrowserController {
  constructor() {
    this.app = Ext.app.Application.instance;
    this.controller = this.app.controllers.map.linear;
    this.protocol = this.controller.linearClient.protocol;
  }

  /**
   * Press a button (sends down + up events)
   * @param {string} buttonId - The hex button ID (e.g., '0x10000001')
   * @param {number} holdTime - How long to hold the button in ms (default: 50)
   */
  pressButton(buttonId, holdTime = 50) {
    // Button down
    this.protocol.notify({ name: 'SCAN_BUTTON', data: [buttonId, 1] });

    // Button up after holdTime
    setTimeout(() => {
      this.protocol.notify({ name: 'SCAN_BUTTON', data: [buttonId, 2] });
    }, holdTime);
  }

  /**
   * Switch Program (Live) bus to a specific input
   * @param {number} input - Input number (1-4) or 5 for INT
   */
  setLive(input) {
    const buttonId = MCX500_BUTTONS.A[`INPUT_${input}`] || MCX500_BUTTONS.A.INT;
    this.pressButton(buttonId);
    console.log(`Switched LIVE to input ${input}`);
  }

  /**
   * Switch Preview (Staging) bus to a specific input
   * @param {number} input - Input number (1-4) or 5 for INT
   */
  setPreview(input) {
    const buttonId = MCX500_BUTTONS.B[`INPUT_${input}`] || MCX500_BUTTONS.B.INT;
    this.pressButton(buttonId);
    console.log(`Switched PREVIEW to input ${input}`);
  }

  /**
   * Perform a CUT transition (instant switch between preview and program)
   */
  cut() {
    this.pressButton(MCX500_BUTTONS.TRANSITION.CUT);
    console.log('CUT transition executed');
  }

  /**
   * Perform an AUTO transition (mix/dissolve between preview and program)
   */
  autoTrans() {
    this.pressButton(MCX500_BUTTONS.TRANSITION.AUTO_TRANS);
    console.log('AUTO TRANS executed');
  }

  /**
   * Toggle recording
   */
  toggleRecording() {
    this.pressButton(MCX500_BUTTONS.RECORDING);
    console.log('Recording toggled');
  }

  /**
   * Toggle streaming
   */
  toggleStreaming() {
    this.pressButton(MCX500_BUTTONS.STREAMING);
    console.log('Streaming toggled');
  }
}

// ============================================================================
// USAGE EXAMPLES (Run in the MCX-500 web interface browser console)
// ============================================================================

/*
// Initialize the controller
const mcx = new MCX500BrowserController();

// Set camera 1 as LIVE (Program bus)
mcx.setLive(1);

// Set camera 2 on PREVIEW (Staging bus)
mcx.setPreview(2);

// Perform a CUT to instantly switch preview to live
mcx.cut();

// Or use AUTO TRANS for a smooth dissolve
mcx.autoTrans();

// Direct button press example
mcx.pressButton('0x10000001'); // Press A1
mcx.pressButton('0x10000011'); // Press B1

// Toggle recording
mcx.toggleRecording();

// Toggle streaming
mcx.toggleStreaming();
*/

// ============================================================================
// AUTOMATION EXAMPLE: Cycle through cameras
// ============================================================================

/*
async function cycleCameras(mcx, interval = 5000) {
  const cameras = [1, 2, 3, 4];
  let currentIndex = 0;

  setInterval(() => {
    const nextCamera = cameras[currentIndex];
    mcx.setPreview(nextCamera);

    // Wait a moment then transition
    setTimeout(() => {
      mcx.autoTrans();
    }, 500);

    currentIndex = (currentIndex + 1) % cameras.length;
  }, interval);
}

// Start cycling through cameras every 5 seconds
// cycleCameras(mcx, 5000);
*/

// ============================================================================
// QUICK START (Copy-paste this into the browser console)
// ============================================================================

/*
// Paste everything above this line first, then run:

const mcx = new MCX500BrowserController();

// Now you can use:
// mcx.setLive(1)      - Set camera 1 live
// mcx.setLive(2)      - Set camera 2 live
// mcx.setPreview(3)   - Set camera 3 on preview
// mcx.cut()           - Cut to preview
// mcx.autoTrans()     - Dissolve to preview
*/

// Export for module usage
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { MCX500_BUTTONS, MCX500BrowserController };
}
