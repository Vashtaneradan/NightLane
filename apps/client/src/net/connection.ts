import { decode, encode, type ClientMessage, type ServerMessage } from '@nightlane/shared';

export type ConnectionStatus = 'connecting' | 'open' | 'closed';

/** Longest wait for an open connection, in ms. */
const CONNECT_TIMEOUT_MS = 5000;

/**
 * WebSocket to the room on the server, with automatic reconnect.
 *
 * lagMs adds an artificial delay with some jitter in both directions
 * (?lag=80, KONZEPT.md, section 10). The order of the messages stays the same,
 * like on a real connection.
 */
export class Connection {
  private ws: WebSocket | null = null;
  private stopped = false;
  private retry = 0;
  private readonly inQueue: { at: number; fn: () => void }[] = [];
  private readonly outQueue: { at: number; fn: () => void }[] = [];

  onMessage: (msg: ServerMessage) => void = () => {};
  onStatus: (status: ConnectionStatus) => void = () => {};
  /** Called after each (re)connect, before other messages. */
  onOpen: () => void = () => {};

  constructor(
    private readonly code: string,
    private readonly lagMs = 0,
  ) {}

  connect(): void {
    this.stopped = false;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${location.host}/api/rooms/${this.code}/ws`);
    this.ws = ws;
    this.onStatus('connecting');
    // Without network, a phone can wait very long for the connection.
    const timeout = setTimeout(() => {
      if (ws.readyState === WebSocket.CONNECTING) this.lost(ws);
    }, CONNECT_TIMEOUT_MS);
    ws.addEventListener('open', () => {
      clearTimeout(timeout);
      if (this.ws !== ws) return;
      this.retry = 0;
      this.onStatus('open');
      this.onOpen();
    });
    ws.addEventListener('message', (e) => {
      if (typeof e.data !== 'string') return;
      const msg = decode<ServerMessage>(e.data);
      if (!msg) return;
      this.delayed('in', () => {
        if (this.ws === ws) this.onMessage(msg);
      });
    });
    ws.addEventListener('close', () => {
      clearTimeout(timeout);
      this.lost(ws);
    });
  }

  /** The socket is gone or no longer answers: connect again after a short time. */
  private lost(ws: WebSocket): void {
    if (this.ws !== ws) return;
    this.ws = null;
    ws.close();
    this.onStatus('closed');
    if (this.stopped) return;
    const wait = Math.min(3000, 300 * 2 ** this.retry++);
    setTimeout(() => this.retryNow(), wait);
  }

  /** The server does not answer any more: do not wait until the browser closes the socket. */
  drop(): void {
    if (this.ws) this.lost(this.ws);
  }

  /** Connect at once when there is no socket, for example when the network is back. */
  retryNow(): void {
    if (!this.stopped && !this.ws) this.connect();
  }

  send(msg: ClientMessage): void {
    const ws = this.ws;
    this.delayed('out', () => {
      if (ws && ws.readyState === WebSocket.OPEN) ws.send(encode(msg));
    });
  }

  close(): void {
    this.stopped = true;
    const ws = this.ws;
    this.ws = null;
    ws?.close();
  }

  private delayed(dir: 'in' | 'out', fn: () => void): void {
    if (this.lagMs <= 0) {
      fn();
      return;
    }
    // Half of the lag in each direction, with jitter. One queue for each
    // direction keeps the order: a message never overtakes an older one.
    const queue = dir === 'in' ? this.inQueue : this.outQueue;
    const last = queue[queue.length - 1]?.at ?? 0;
    const at = Math.max(last, performance.now() + (this.lagMs / 2) * (0.6 + Math.random() * 0.8));
    queue.push({ at, fn });
    if (queue.length === 1) this.pump(queue);
  }

  private pump(queue: { at: number; fn: () => void }[]): void {
    const head = queue[0];
    if (!head) return;
    setTimeout(() => {
      while (queue.length > 0 && (queue[0] as { at: number }).at <= performance.now() + 1) (queue.shift() as { fn: () => void }).fn();
      this.pump(queue);
    }, Math.max(0, head.at - performance.now()));
  }
}
