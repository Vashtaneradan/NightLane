// wrangler needs the assets folder of the client, also before the first client build.
import { mkdirSync } from 'node:fs';

mkdirSync(new URL('../../client/dist', import.meta.url), { recursive: true });
