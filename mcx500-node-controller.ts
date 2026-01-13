/**
 * MCX-500 Node.js Controller
 *
 * This module allows controlling the Sony MCX-500 video switcher from Node.js
 * using WebSocket and MessagePack protocol.
 *
 * Requirements:
 *   npm install ws @msgpack/msgpack
 *
 * Usage:
 *   import { MCX500Controller } from './mcx500-node-controller';
 *
 *   const mcx = new MCX500Controller('192.168.18.93');
 *   await mcx.connect();
 *   mcx.setLive(1);      // Camera 1 live
 *   mcx.setPreview(2);   // Camera 2 on preview
 *   mcx.cut();           // Switch preview to live
 */

import WebSocket from 'ws';
import { encode, decode } from '@msgpack/msgpack';

// Button ID constants
export const MCX500_BUTTONS = {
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
} as const;

interface MCX500Message {
  name: string;
  data: unknown[];
}

export class MCX500Controller {
  private ws: WebSocket | null = null;
  private host: string;
  private port: number;
  private msgId: number = 0;
  private connected: boolean = false;

  constructor(host: string = '192.168.18.93', port: number = 80) {
    this.host = host;
    this.port = port;
  }

  /**
   * Connect to the MCX-500 WebSocket
   */
  async connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      const url = `ws://${this.host}:${this.port}/linear`;
      console.log(`Connecting to MCX-500 at ${url}...`);

      this.ws = new WebSocket(url);
      this.ws.binaryType = 'arraybuffer';

      this.ws.on('open', () => {
        console.log('Connected to MCX-500');
        this.connected = true;
        resolve();
      });

      this.ws.on('message', (data: ArrayBuffer) => {
        try {
          const decoded = decode(new Uint8Array(data));
          console.log('Received:', JSON.stringify(decoded));
        } catch (e) {
          // Some messages may not be msgpack
        }
      });

      this.ws.on('error', (error) => {
        console.error('WebSocket error:', error);
        reject(error);
      });

      this.ws.on('close', () => {
        console.log('Disconnected from MCX-500');
        this.connected = false;
      });
    });
  }

  /**
   * Disconnect from the MCX-500
   */
  disconnect(): void {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }

  /**
   * Send a notify message (fire-and-forget)
   */
  private sendNotify(message: MCX500Message): void {
    if (!this.ws || !this.connected) {
      throw new Error('Not connected to MCX-500');
    }

    // Linear protocol notify format: [2, method, params]
    const packet = [2, message.name, message.data];
    const encoded = encode(packet);

    this.ws.send(encoded);
  }

  /**
   * Press a button (sends down + up events)
   * @param buttonId - The hex button ID (e.g., '0x10000001')
   * @param holdTime - How long to hold the button in ms (default: 50)
   */
  pressButton(buttonId: string, holdTime: number = 50): void {
    // Button down
    this.sendNotify({ name: 'SCAN_BUTTON', data: [buttonId, 1] });

    // Button up after holdTime
    setTimeout(() => {
      this.sendNotify({ name: 'SCAN_BUTTON', data: [buttonId, 2] });
    }, holdTime);
  }

  /**
   * Switch Program (Live) bus to a specific input
   * @param input - Input number (1-4) or 5 for INT
   */
  setLive(input: number): void {
    const key = input === 5 ? 'INT' : `INPUT_${input}` as keyof typeof MCX500_BUTTONS.A;
    const buttonId = MCX500_BUTTONS.A[key];
    if (!buttonId) {
      throw new Error(`Invalid input: ${input}. Must be 1-4 or 5 (INT)`);
    }
    this.pressButton(buttonId);
    console.log(`Switched LIVE to input ${input}`);
  }

  /**
   * Switch Preview (Staging) bus to a specific input
   * @param input - Input number (1-4) or 5 for INT
   */
  setPreview(input: number): void {
    const key = input === 5 ? 'INT' : `INPUT_${input}` as keyof typeof MCX500_BUTTONS.B;
    const buttonId = MCX500_BUTTONS.B[key];
    if (!buttonId) {
      throw new Error(`Invalid input: ${input}. Must be 1-4 or 5 (INT)`);
    }
    this.pressButton(buttonId);
    console.log(`Switched PREVIEW to input ${input}`);
  }

  /**
   * Perform a CUT transition (instant switch between preview and program)
   */
  cut(): void {
    this.pressButton(MCX500_BUTTONS.TRANSITION.CUT);
    console.log('CUT transition executed');
  }

  /**
   * Perform an AUTO transition (mix/dissolve between preview and program)
   */
  autoTrans(): void {
    this.pressButton(MCX500_BUTTONS.TRANSITION.AUTO_TRANS);
    console.log('AUTO TRANS executed');
  }

  /**
   * Toggle BKGD (Background) mode
   */
  toggleBkgd(): void {
    this.pressButton(MCX500_BUTTONS.TRANSITION.BKGD);
    console.log('BKGD toggled');
  }

  /**
   * Toggle EFFECT mode
   */
  toggleEffect(): void {
    this.pressButton(MCX500_BUTTONS.TRANSITION.EFFECT);
    console.log('EFFECT toggled');
  }

  /**
   * Toggle recording
   */
  toggleRecording(): void {
    this.pressButton(MCX500_BUTTONS.RECORDING);
    console.log('Recording toggled');
  }

  /**
   * Toggle streaming
   */
  toggleStreaming(): void {
    this.pressButton(MCX500_BUTTONS.STREAMING);
    console.log('Streaming toggled');
  }

  /**
   * Check if connected
   */
  isConnected(): boolean {
    return this.connected;
  }
}

// ============================================================================
// EXAMPLE USAGE
// ============================================================================

async function main() {
  const mcx = new MCX500Controller('192.168.18.93');

  try {
    await mcx.connect();

    // Set camera 1 as LIVE
    mcx.setLive(1);

    // Wait a bit
    await new Promise(r => setTimeout(r, 1000));

    // Set camera 2 on PREVIEW
    mcx.setPreview(2);

    // Wait then transition
    await new Promise(r => setTimeout(r, 1000));

    // Cut to preview (camera 2 goes live)
    mcx.cut();

    // Keep connection alive for a bit
    await new Promise(r => setTimeout(r, 2000));

    mcx.disconnect();
  } catch (error) {
    console.error('Error:', error);
  }
}

// Run if executed directly
if (require.main === module) {
  main();
}
