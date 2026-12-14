/** Render web host. Kept while that service stays up during the Fly move. */
export const RENDER_WEB_ORIGIN = "https://the-code-fs7y.onrender.com";

/**
 * Public browser origin for CORS.
 * WEB_ORIGIN wins when it is set. Otherwise PUBLIC_HOST is a hostname
 * (no scheme) and the origin is https:// that host. One of those values
 * is the source of truth; fly.toml sets only PUBLIC_HOST.
 */
export function resolveWebOrigin(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const explicit = env.WEB_ORIGIN?.trim().replace(/\/+$/, "");
  if (explicit) return explicit;
  const host = env.PUBLIC_HOST?.trim();
  if (!host || host.includes("://") || host.includes("/")) return undefined;
  return `https://${host}`;
}
