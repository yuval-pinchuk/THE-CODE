import { Clipboard } from "@capacitor/clipboard";
import { Capacitor } from "@capacitor/core";

export async function copyText(value: string): Promise<boolean> {
  try {
    if (Capacitor.isNativePlatform()) {
      await Clipboard.write({ string: value });
      return true;
    }
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    return false;
  }
}
