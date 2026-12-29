// Minimal RFC 6455 WebSocket server (text frames), no dependencies.
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';

const MAX_MESSAGE = 16 * 1024;

export class Socket extends EventEmitter {
  constructor(raw) {
    super();
    this.raw = raw;
    this.open = true;
    this.alive = true;
    this.buffer = Buffer.alloc(0);
    this.parts = [];
    raw.setNoDelay(true);
    raw.on('data', d => this.read(d));
    raw.on('close', () => this.closed());
    raw.on('error', () => this.closed());
  }
  closed() {
    if (!this.open) return;
    this.open = false;
    this.raw.destroy();
    this.emit('close');
  }
  frame(opcode, payload) {
    if (!this.open) return;
    const n = payload.length;
    let head;
    if (n < 126) head = Buffer.from([0x80 | opcode, n]);
    else if (n < 65536) { head = Buffer.alloc(4); head[0] = 0x80 | opcode; head[1] = 126; head.writeUInt16BE(n, 2); }
    else { head = Buffer.alloc(10); head[0] = 0x80 | opcode; head[1] = 127; head.writeBigUInt64BE(BigInt(n), 2); }
    this.raw.write(Buffer.concat([head, payload]));
    if (this.raw.writableLength > 2_000_000) this.closed(); // client can't keep up
  }
  send(obj) { this.frame(1, Buffer.from(JSON.stringify(obj))); }
  ping() { this.frame(9, Buffer.alloc(0)); }
  close() { this.frame(8, Buffer.alloc(0)); this.closed(); }
  read(data) {
    this.buffer = Buffer.concat([this.buffer, data]);
    while (this.open && this.buffer.length >= 2) {
      const b = this.buffer;
      const fin = b[0] & 0x80, opcode = b[0] & 0x0f, masked = b[1] & 0x80;
      let len = b[1] & 0x7f, off = 2;
      if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); off = 4; }
      else if (len === 127) return this.close();
      if (!masked || len > MAX_MESSAGE) return this.close();
      if (b.length < off + 4 + len) return;
      const mask = b.subarray(off, off + 4);
      const body = Buffer.from(b.subarray(off + 4, off + 4 + len));
      for (let i = 0; i < body.length; i++) body[i] ^= mask[i & 3];
      this.buffer = b.subarray(off + 4 + len);
      if (opcode === 8) return this.close();
      if (opcode === 9) { this.frame(10, body); continue; }
      if (opcode === 10) { this.alive = true; continue; }
      this.parts.push(body);
      if (this.parts.reduce((s, p) => s + p.length, 0) > MAX_MESSAGE) return this.close();
      if (fin) {
        const text = Buffer.concat(this.parts).toString('utf8');
        this.parts = [];
        this.emit('message', text);
      }
    }
  }
}

export function accept(req, raw) {
  const key = req.headers['sec-websocket-key'];
  if (!key) { raw.destroy(); return null; }
  const hash = createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  raw.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
    `Sec-WebSocket-Accept: ${hash}\r\n\r\n`);
  return new Socket(raw);
}
