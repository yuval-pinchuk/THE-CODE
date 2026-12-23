/** Calendar-tile month labels. Index 0 = January. Locked copy from Daily Challenge #132. */
export const dailyMonthShort = {
  he: [
    "בינו׳",
    "בפבר׳",
    "במרץ",
    "באפר׳",
    "במאי",
    "ביוני",
    "ביולי",
    "באוג׳",
    "בספט׳",
    "באוק׳",
    "בנוב׳",
    "בדצמ׳",
  ],
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
} as const;

export function monthShort(locale: "he" | "en", monthIndex: number): string {
  const list = dailyMonthShort[locale] ?? dailyMonthShort.en;
  return list[monthIndex] ?? "";
}
