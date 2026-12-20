import { DurableObject } from 'cloudflare:workers';
import { decode, encode, type ClientMessage, type ServerMessage } from '@nightlane/shared';
import { RoomCore, type Conn, type RoomData } from './roomCore.ts';
import type { Env } from './index.ts';

/** A room without any connection is deleted after this time, in ms. */
const IDLE_LIFETIME_MS = 24 * 60 * 60 * 1000;
/** Interval of the server loop while a race runs, in ms. */
const UPDATE_MS = 50;

interface Attachment {
  playerId: string | null;
}

/**
 * One Durable Object for each room (KONZEPT.md, section 2.2). It holds the
 * WebSockets of all devices in the room and the final simulation.
 *
 * The WebSocket Hibernation API lets Cloudflare remove the object from memory
 * while the room waits in the lobby. The lobby is saved in the storage, and
 * each socket keeps its player id as an attachment.
 */
export class Room extends DurableObject<Env> {
  private core: RoomCore | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly conns = new WeakMap<WebSocket, Conn>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    void ctx.blockConcurrencyWhile(async () => {
      const data = await ctx.storage.get<RoomData>('room');
      if (!data) return;
      this.core = this.createCore(data.code, data);
      for (const ws of ctx.getWebSockets()) this.core.attach(this.conn(ws));
    });
  }

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/init') {
      if (this.core) return new Response('exists', { status: 409 });
      const code = url.searchParams.get('code') ?? '';
      this.core = this.createCore(code);
      await this.ctx.storage.put('room', { code, template: 'line', players: [], joinCounter: 0, raceCounter: 0 } satisfies RoomData);
      await this.touch();
      return Response.json({ code });
    }
    if (!this.core) return new Response('Raum nicht gefunden.', { status: 404 });
    if (url.pathname === '/info') {
      return Response.json({ code: this.core.code, players: this.core.playerCount(), racing: this.core.running });
    }
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('WebSocket erwartet.', { status: 426 });
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ playerId: null } satisfies Attachment);
    this.core.open(this.conn(server));
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (!this.core || typeof message !== 'string') return;
    const msg = decode<ClientMessage>(message);
    if (!msg) return;
    this.core.message(this.conn(ws), msg);
    this.updateTimer();
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    this.core?.close(this.conn(ws));
    this.updateTimer();
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws);
  }

  override async alarm(): Promise<void> {
    if (this.ctx.getWebSockets().length > 0) {
      await this.touch();
      return;
    }
    await this.ctx.storage.deleteAll();
    this.core = null;
  }

  private createCore(code: string, data?: RoomData): RoomCore {
    return new RoomCore(
      code,
      {
        now: () => Date.now(),
        randomId: () => crypto.randomUUID(),
        persist: (d) => {
          void this.ctx.storage.put('room', d);
          void this.touch();
        },
      },
      data,
    );
  }

  /** Move the time of the cleanup alarm. */
  private async touch(): Promise<void> {
    await this.ctx.storage.setAlarm(Date.now() + IDLE_LIFETIME_MS);
  }

  /** The server loop runs only during a race. Without it, the room can hibernate. */
  private updateTimer(): void {
    const running = this.core?.running ?? false;
    if (running && !this.timer) {
      this.timer = setInterval(() => {
        this.core?.update();
        if (!this.core?.running) this.updateTimer();
      }, UPDATE_MS);
    } else if (!running && this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private conn(ws: WebSocket): Conn {
    let conn = this.conns.get(ws);
    if (!conn) {
      conn = {
        send: (msg: ServerMessage) => {
          try {
            ws.send(encode(msg));
          } catch {
            // The socket is closing. webSocketClose follows.
          }
        },
        get playerId(): string | null {
          return (ws.deserializeAttachment() as Attachment | null)?.playerId ?? null;
        },
        set playerId(id: string | null) {
          ws.serializeAttachment({ playerId: id } satisfies Attachment);
        },
      };
      this.conns.set(ws, conn);
    }
    return conn;
  }
}
