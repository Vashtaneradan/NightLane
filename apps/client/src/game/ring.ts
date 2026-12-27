import { MeshSimple, type Texture } from 'pixi.js';

/** Corners of a ring. With 160 corners, a ring with a radius of 1 m is still round to 0.2 mm. */
export const CORNERS = 160;

/** Ring with an inner and an outer corner at each angle. The texture goes from the inner to the outer edge. */
export function ringMesh(texture: Texture): MeshSimple {
  const uvs = new Float32Array((CORNERS + 1) * 4);
  const indices = new Uint32Array(CORNERS * 6);
  for (let i = 0; i <= CORNERS; i++) uvs.set([0, 0.5, 1, 0.5], i * 4);
  for (let i = 0; i < CORNERS; i++) {
    const a = i * 2;
    indices.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], i * 6);
  }
  return new MeshSimple({ texture, vertices: new Float32Array(uvs.length), uvs, indices });
}

/** Move the corners of a ring: center, inner radius and outer radius in mm. */
export function setRing(ring: MeshSimple, center: { x: number; y: number }, inner: number, outer: number): void {
  const vertices = ring.vertices;
  for (let i = 0; i <= CORNERS; i++) {
    const angle = (i / CORNERS) * 2 * Math.PI;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const k = i * 4;
    vertices[k] = center.x + cos * inner;
    vertices[k + 1] = center.y + sin * inner;
    vertices[k + 2] = center.x + cos * outer;
    vertices[k + 3] = center.y + sin * outer;
  }
}
