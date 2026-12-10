// lib/rio/assets.ts — optional artwork overrides. Rio is complete as SVG (components/rio/RioAvatar.tsx). To replace an
// expression with a transparent WebP/PNG render later, put the file under public/rio/ and list it here; nothing else
// changes. An image that fails to load falls back to the SVG, so a missing file can never leave Rio blank.
import type { RioExpressionName } from './expression'

export const RIO_IMAGE_OVERRIDES: Partial<Record<RioExpressionName, string>> = {
  // wave: '/rio/wave.webp',
  // celebrate: '/rio/celebrate.webp',
}
