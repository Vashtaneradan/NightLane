// Link preview (KONZEPT.md, section 8.5): messengers and social networks show the
// image of a shared link only with an absolute address. index.html has the address
// of our server. For an other server, this sets its public address in the meta tags.
//
//   PUBLIC_URL=https://nightlane.example node scripts/link-preview.mjs dist/index.html
//
// "pnpm build" runs it, and the Docker container runs it at the start. Without
// PUBLIC_URL the file does not change, and the preview uses the image of our server.
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

/** Path of the preview image (apps/client/public). */
export const PREVIEW_IMAGE = '/og-image.jpg';

const TAGS = /(<meta\s+(?:property|name)="(?:og:image|twitter:image)"\s+content=")[^"]*(")/g;

/** The address without a slash at the end and safe in an HTML attribute. Error if it is not http or https. */
export function publicBase(url) {
  let u = null;
  try {
    u = new URL(url.trim());
  } catch {
    // Not an address. The error follows.
  }
  if (!u || (u.protocol !== 'https:' && u.protocol !== 'http:')) {
    throw new Error(`PUBLIC_URL must be an address that starts with https:// or http://, not "${url}".`);
  }
  return `${u.origin}${u.pathname}`.replace(/\/+$/, '').replaceAll('&', '&amp;');
}

/** index.html with the absolute address of the preview image. Can run again with an other address. */
export function setPublicUrl(html, url) {
  const base = publicBase(url);
  return html.replace(TAGS, (_, start, end) => `${start}${base}${PREVIEW_IMAGE}${end}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.argv[2];
  const url = process.env.PUBLIC_URL?.trim();
  if (!file) {
    console.error('Usage: PUBLIC_URL=https://… node scripts/link-preview.mjs <index.html>');
    process.exit(2);
  }
  if (url) {
    try {
      const html = await readFile(file, 'utf8');
      await writeFile(file, setPublicUrl(html, url));
      console.log(`Link preview: ${publicBase(url)}${PREVIEW_IMAGE}`);
    } catch (e) {
      console.error(`Link preview: ${e instanceof Error ? e.message : e}`);
      process.exit(1);
    }
  } else {
    console.log('Link preview: PUBLIC_URL is not set. The preview image comes from the address in index.html.');
  }
}
