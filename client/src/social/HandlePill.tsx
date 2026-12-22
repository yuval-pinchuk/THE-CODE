import { useI18n } from "../i18n/I18nProvider";
import { bareHandle } from "./displayName";

type Props = {
  handle: string | null;
  onClick: () => void;
  /** When true, show subtle chevron for profile entry (#111). */
  opensProfile?: boolean;
};

export default function HandlePill({ handle, onClick, opensProfile = false }: Props) {
  const { t } = useI18n();
  const bare = bareHandle(handle);
  return (
    <button
      type="button"
      className={`handle-pill${opensProfile && bare ? " handle-pill-profile" : ""}`}
      onClick={onClick}
      aria-label={bare && opensProfile ? t("profileOpenAria") : undefined}
    >
      {bare ? (
        <>
          <bdi className="nl-handle" dir="ltr">
            @{bare}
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
