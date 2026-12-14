/** Drop Android's launch splash. Missing on the web, and safe to call twice. */
export function releaseNativeSplash(): void {
  try {
    const native = (window as unknown as { NineLockNative?: { videoPainted?: () => void } })
      .NineLockNative;
    native?.videoPainted?.();
  } catch {
    /* web */
  }
}
