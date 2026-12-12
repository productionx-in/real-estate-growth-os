// Geometry for the isometric masterplan: plain functions so they can be tested without a renderer.
export function parsePoints(s: string): [number, number][] { return s.split(' ').map((p) => p.split(',').map(Number) as [number, number]) }
/** A side face is drawn only when its outward normal points towards the camera (south-east). */
export function faceVisible(a: [number, number], b: [number, number]): boolean { const dx = b[0] - a[0], dy = b[1] - a[1]; return dy - dx > 0 }
