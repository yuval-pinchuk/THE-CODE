import type { CSSProperties, ReactNode } from "react";
import Avatar from "../components/Avatar";
import type { AvatarConfig } from "../../../shared/avatar";

type Props = {
  avatar: AvatarConfig;
  name: string;
  size: number;
  ariaLabel: string;
  onOpen: () => void;
  className?: string;
  /** Extra content after the avatar (unused; keeps API flexible). */
  children?: ReactNode;
  style?: CSSProperties;
};

/**
 * Clickable Lock-Bot avatar with a ≥44×44 hit target (issue #131).
 * Own avatars and bots must never use this — callers gate that.
 */
export default function PlayerAvatarButton({
  avatar,
  name,
  size,
  ariaLabel,
  onOpen,
  className,
  style,
}: Props) {
  // Keep layout at `size` (podium/standings), expand the hit target to ≥44 via
  // padding + negative margin so rows don't grow (results-podium layout).
  const pad = Math.max(0, (44 - size) / 2);
  return (
    <button
      type="button"
      className={`player-avatar-btn${className ? ` ${className}` : ""}`}
      aria-label={ariaLabel}
      onClick={(event) => {
        event.stopPropagation();
        onOpen();
      }}
      style={{
        width: size,
        height: size,
        padding: pad,
        margin: -pad,
        boxSizing: "content-box",
        flex: "0 0 auto",
        ...style,
      }}
    >
      <Avatar avatar={avatar} name={name} size={size} decorative className={className} />
    </button>
  );
}
