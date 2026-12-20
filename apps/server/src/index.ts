/**
 * Entry of the Cloudflare Worker (KONZEPT.md, section 2.2).
 *
 *   POST /api/rooms           new room, answers { code }
 *   GET  /api/rooms/CODE      info about a room, 404 when it does not exist
 *   GET  /api/rooms/CODE/ws   WebSocket to the room
 *
 * All other paths serve the built client from apps/client/dist.
 */
import { Room } from './room.ts';

export { Room };

export interface Env {
  ROOMS: DurableObjectNamespace<Room>;
  ASSETS?: Fetcher;
}

/** Room codes without characters that look alike, such as 0/O and 1/I (KONZEPT.md, section 8.5). */
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 4;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/api/rooms') {
      if (request.method !== 'POST') return new Response('POST erwartet.', { status: 405 });
      for (let attempt = 0; attempt < 8; attempt++) {
        const code = randomCode();
        const res = await roomStub(env, code).fetch(`https://room/init?code=${code}`, { method: 'POST' });
        if (res.ok) return Response.json({ code });
      }
      return new Response('Kein freier Raumcode gefunden.', { status: 503 });
    }
    const m = /^\/api\/rooms\/([A-Za-z0-9]{4})(\/ws)?$/.exec(url.pathname);
    if (m) {
      const code = (m[1] as string).toUpperCase();
      const stub = roomStub(env, code);
      if (m[2]) return stub.fetch(new Request('https://room/ws', request));
      return stub.fetch('https://room/info');
    }
    if (url.pathname.startsWith('/api/')) return new Response('Nicht gefunden.', { status: 404 });
    return env.ASSETS ? env.ASSETS.fetch(request) : new Response('Client nicht gebaut.', { status: 404 });
  },
} satisfies ExportedHandler<Env>;

function roomStub(env: Env, code: string): DurableObjectStub<Room> {
  return env.ROOMS.get(env.ROOMS.idFromName(code));
}

function randomCode(): string {
  const bytes = new Uint8Array(CODE_LENGTH);
  crypto.getRandomValues(bytes);
  let code = '';
  for (const b of bytes) code += CODE_CHARS[b % CODE_CHARS.length];
  return code;
}
