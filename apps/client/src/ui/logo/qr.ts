/**
 * Place of the app icon in the middle of a QR code, in modules: from (incl.) to (excl.),
 * the same for x and y. The icon covers about 22 % of the width of the code
 * without the quiet zone, so about 5 % of its area. Error correction H restores 30 %.
 */
export function qrLogoBox(size: number, border: number): { from: number; to: number } {
  const target = (size - 2 * border) * 0.22;
  let logo = Math.round(target);
  // Same parity as the size: then the icon is exactly in the middle. Take the nearer of the two sizes.
  if ((size - logo) % 2 !== 0) logo += target > logo ? 1 : -1;
  const from = (size - logo) / 2;
  return { from, to: from + logo };
}
