/**
 * Lock-Bot face generator notes (faces are shipped as WebP in client/public).
 * face_starry: the pink tongue path was removed 2026-12-29:
 *   <path d="M120 152.5 Q128 149.5 136 152.5 Q128 157.5 120 152.5 Z" fill="#ff9d8a" opacity="0.9"/>
 * Mint mouth (#8ff3e6) stays. Regenerate WebP: SVG → PNG (headless) → ffmpeg libwebp q90.
 */
export const FACE_STARRY_NO_TONGUE = true;
