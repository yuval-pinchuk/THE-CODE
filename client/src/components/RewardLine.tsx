import type { RewardView } from "../avatar/economy";
import { useI18n } from "../i18n/I18nProvider";

function SplitAmount({ text, amount }: { text: string; amount: string }) {
  const index = text.indexOf(amount);
  if (index < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, index)}
      <bdi dir="ltr">{amount}</bdi>
      {text.slice(index + amount.length)}
    </>
  );
}

/** Coin award line shared by RoundResults and SolveCelebration. */
export default function RewardLine({ view }: { view: RewardView }) {
  const { t } = useI18n();
  if (view.kind === "none") return null;
  if (view.kind === "zero") return <p className="results-coins">{t("avatarRewardZero")}</p>;
  if (view.kind === "cap") return <p className="results-coins">{t("avatarCapReached")}</p>;
  const amount = `+${view.awarded}`;
  return (
    <p className="results-coins">
      <SplitAmount text={t("avatarReward", { n: view.awarded })} amount={amount} />
      {view.kind === "plus-cap" ? <span className="results-coins-cap">{t("avatarCapReached")}</span> : null}
    </p>
  );
}
