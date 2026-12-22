import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PREVIEW_IMAGE, publicBase, setPublicUrl } from '../scripts/link-preview.mjs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const meta = (page: string, key: string): string | undefined =>
  new RegExp(`<meta\\s+(?:property|name)="${key}"\\s+content="([^"]*)"`).exec(page)?.[1];

describe('link preview', () => {
  it('has the tags for Open Graph and Twitter in index.html', () => {
    for (const key of ['og:title', 'og:description', 'og:image:alt', 'twitter:title', 'description']) expect(meta(html, key)).toBeTruthy();
    // Absolute: most services load the image only from an absolute address.
    expect(meta(html, 'og:image')).toBe(`https://nightlane.kanti.dev${PREVIEW_IMAGE}`);
    expect(meta(html, 'twitter:image')).toBe(`https://nightlane.kanti.dev${PREVIEW_IMAGE}`);
    expect(meta(html, 'twitter:card')).toBe('summary_large_image');
    expect([meta(html, 'og:image:width'), meta(html, 'og:image:height')]).toEqual(['1200', '630']);
  });

  it('sets the address of an other server in both tags, also a second time', () => {
    const once = setPublicUrl(html, 'https://nightlane.example/');
    expect(meta(once, 'og:image')).toBe('https://nightlane.example/og-image.jpg');
    expect(meta(once, 'twitter:image')).toBe('https://nightlane.example/og-image.jpg');
    const twice = setPublicUrl(once, 'https://other.example');
    expect(meta(twice, 'og:image')).toBe('https://other.example/og-image.jpg');
    // Nothing else changes.
    expect(twice.replaceAll('https://other.example/og-image.jpg', 'https://nightlane.kanti.dev/og-image.jpg')).toBe(html);
  });

  it('accepts only http and https and keeps the attribute safe', () => {
    expect(publicBase(' https://a.example/spiel/ ')).toBe('https://a.example/spiel');
    expect(publicBase('http://192.168.1.20:8080')).toBe('http://192.168.1.20:8080');
    expect(publicBase('https://a.example/x"y<z&q')).toBe('https://a.example/x%22y%3Cz&amp;q');
    expect(() => publicBase('javascript:alert(1)')).toThrow();
    expect(() => publicBase('nightlane.example')).toThrow();
  });
});
