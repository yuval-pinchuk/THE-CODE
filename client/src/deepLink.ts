/** Room code from an https invite or the ninelock://room/1234 fallback. */
export function roomCodeFromDeepLink(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "ninelock:") {
      const fromQuery = parsed.searchParams.get("room")?.trim() ?? "";
      if (/^\d{4}$/.test(fromQuery)) return fromQuery;
      const pathMatch = parsed.pathname.match(/(\d{4})/);
      if (pathMatch) return pathMatch[1];
      if (/^\d{4}$/.test(parsed.hostname)) return parsed.hostname;
      return null;
    }
    const room = parsed.searchParams.get("room")?.trim() ?? "";
    return /^\d{4}$/.test(room) ? room : null;
  } catch {
    return null;
  }
}
