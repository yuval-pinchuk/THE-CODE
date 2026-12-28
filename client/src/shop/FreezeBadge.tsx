import { useI18n } from "../i18n/I18nProvider";

export function FreezeShieldIcon({ size = 14 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" width={size} height={size}>
      <path
        d="M12 2.8 4.5 5.6v5.6c0 4.6 3.2 8.6 7.5 10 4.3-1.4 7.5-5.4 7.5-10V5.6z"
        fill="#e3f4fd"
        stroke="#1f7fb8"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path
        d="M12 7v9M8.1 9.25l7.8 4.5M15.9 9.25l-7.8 4.5"
        stroke="#4fb3e8"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Icy shield with the number of Streak Freezes owned; nothing when there are none. */
export default function FreezeBadge({ count }: { count: number | null | undefined }) {
  const { t } = useI18n();
  const n = Number.isFinite(count) ? Math.max(0, Math.floor(count as number)) : 0;
  if (n <= 0) return null;
  return (
    <span className="freeze-badge" role="img" aria-label={t("freezeCountAria", { n })}>
      <FreezeShieldIcon />
      <bdi dir="ltr">{n}</bdi>
    </span>
  );
}
