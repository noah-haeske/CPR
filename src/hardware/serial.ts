import { encodeCommand, parseDeviceLine } from './protocol'
import { BaseAdapter, type HardwareCapability, type HardwareCommand } from './types'

// Minimal Web Serial typings (the API is Chromium-only and not in lib.dom yet).
interface SerialPortLike {
  open(opts: { baudRate: number }): Promise<void>
  close(): Promise<void>
  readable: ReadableStream<Uint8Array> | null
  writable: WritableStream<Uint8Array> | null
}
interface SerialLike {
  requestPort(): Promise<SerialPortLike>
}

function getSerial(): SerialLike | undefined {
  return (navigator as unknown as { serial?: SerialLike }).serial
}

/**
 * USB / serial training device speaking the newline-delimited JSON protocol
 * in protocol.ts. Works for DIY Arduino/ESP32 manikins and AED trainers, and
 * for vendor devices through a small bridge that translates to this protocol.
 */
export class WebSerialAdapter extends BaseAdapter {
  readonly id = 'web-serial'
  readonly name = 'USB / serial device'
  readonly description = 'Manikin or AED trainer over USB (Web Serial, Chrome or Edge). JSON-lines protocol, 115200 baud.'
  readonly capabilities: HardwareCapability[] = ['compressions', 'ventilations', 'pads', 'buttons', 'prompts']
  baudRate = 115200
  private port: SerialPortLike | null = null
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null
  private writer: WritableStreamDefaultWriter<Uint8Array> | null = null
  private encoder = new TextEncoder()

  isSupported() {
    return typeof navigator !== 'undefined' && !!getSerial()
  }

  async connect() {
    const serial = getSerial()
    if (!serial) {
      this.setStatus('error', 'Web Serial is not available in this browser (use Chrome or Edge on desktop).')
      return
    }
    try {
      this.setStatus('connecting')
      const port = await serial.requestPort()
      await port.open({ baudRate: this.baudRate })
      this.port = port
      this.writer = port.writable?.getWriter() ?? null
      this.setStatus('connected')
      void this.readLoop()
    } catch (err) {
      this.setStatus('error', err instanceof Error ? err.message : String(err))
    }
  }

  private async readLoop() {
    const port = this.port
    if (!port?.readable) return
    const decoder = new TextDecoder()
    let buffer = ''
    this.reader = port.readable.getReader()
    try {
      for (;;) {
        const { value, done } = await this.reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        let nl: number
        while ((nl = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, nl)
          buffer = buffer.slice(nl + 1)
          const ev = parseDeviceLine(line)
          if (ev) this.emit(ev)
        }
      }
    } catch (err) {
      this.setStatus('error', err instanceof Error ? err.message : String(err))
    } finally {
      this.reader?.releaseLock()
      this.reader = null
    }
  }

  send(cmd: HardwareCommand) {
    if (!this.writer) return
    void this.writer.write(this.encoder.encode(encodeCommand(cmd))).catch(() => {})
  }

  async disconnect() {
    try {
      await this.reader?.cancel()
      this.writer?.releaseLock()
      await this.port?.close()
    } catch {
      // ignore
    }
    this.port = null
    this.writer = null
    this.setStatus('disconnected')
  }
}
