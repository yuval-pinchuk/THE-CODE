import { useI18n } from "../i18n/I18nProvider";

type Props = {
  handle: string | null;
  onClick: () => void;
  /** When true, show subtle chevron for profile entry (#111). */
  opensProfile?: boolean;
};

export default function HandlePill({ handle, onClick, opensProfile = false }: Props) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      className={`handle-pill${opensProfile && handle ? " handle-pill-profile" : ""}`}
      onClick={onClick}
      aria-label={handle && opensProfile ? t("profileOpenAria") : undefined}
    >
      {handle ? (
        <>
          <bdi className="nl-handle" dir="ltr">
            @{handle}
          </bdi>
          {opensProfile ? (
            <span className="handle-pill-chevron" aria-hidden="true">
              ‹
            </span>
          ) : null}
        </>
      ) : (
        t("handlePillChoose")
      )}
    </button>
  );
}
