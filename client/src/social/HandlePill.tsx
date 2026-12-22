import { useI18n } from "../i18n/I18nProvider";

type Props = {
  handle: string | null;
  onClick: () => void;
};

export default function HandlePill({ handle, onClick }: Props) {
  const { t } = useI18n();
  return (
    <button type="button" className="handle-pill" onClick={onClick}>
      {handle ? (
        <bdi className="nl-handle" dir="ltr">
          @{handle}
        </bdi>
      ) : (
        t("handlePillChoose")
      )}
    </button>
  );
}
