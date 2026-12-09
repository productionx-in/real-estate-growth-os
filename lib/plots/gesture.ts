// lib/plots/gesture.ts — telling a tap from a pan on the plot map. A finger always wobbles a little: under TAP_SLOP
// CSS pixels of travel the touch is a tap on the plot under it; from there on it pans (or spins, in 3D) the map.
export const TAP_SLOP = 6

export function isPan(dx: number, dy: number): boolean {
  return Math.hypot(dx, dy) >= TAP_SLOP
}
