import React, { useEffect, useState } from "react";
import { equippedLayerPaths, sanitizeAvatar, type AvatarConfig } from "../../../shared/avatar";
import { avatarUrl, badgeColor, firstGrapheme } from "../avatar/layers";

type Props = {
  avatar: AvatarConfig;
  name: string;
  size: number;
  /** Decorative beside a visible name: not announced. */
  decorative?: boolean;
  className?: string;
};

export default function Avatar({ avatar, name, size, decorative = true, className }: Props) {
  const clean = sanitizeAvatar(avatar);
  const urls = equippedLayerPaths(clean).map(avatarUrl);
  const layerKey = urls.join("|");
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setReady(false);
    setFailed(false);
    const list = layerKey.split("|").filter(Boolean);
    const images = list.map(
      (url) =>
        new Promise<void>((resolve, reject) => {
          const image = new Image();
          image.decoding = "async";
          image.onload = () => resolve();
          image.onerror = () => reject(new Error("avatar layer"));
          image.src = url;
        }),
    );
    Promise.all(images)
      .then(() => {
        if (!cancelled) setReady(true);
      })
      .catch(() => {
        if (!cancelled) {
          setFailed(true);
          setReady(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [layerKey]);

  const letter = firstGrapheme(name);
  const fontSize = Math.max(12, Math.round(size * 0.42));

  return (
    <div
      className={`avatar-root${ready && !failed ? " is-ready" : ""}${className ? ` ${className}` : ""}`}
      style={{ width: size, height: size }}
      dir="ltr"
      data-body={clean.finish ?? clean.body}
      data-face={clean.face}
      data-hat={clean.hat ?? ""}
      data-finish={clean.finish ?? ""}
      data-side={clean.side ?? ""}
      data-shackle={clean.hat ? "hidden" : "visible"}
      data-avatar-size={size}
      aria-hidden={decorative ? true : undefined}
    >
      {!failed ? (
        <div className="avatar-stage" style={{ transform: `scale(${size / 256})` }}>
          <div className="avatar-clip">
            {urls.map((url) => (
              <img key={url} className="avatar-layer" src={url} alt="" draggable={false} />
            ))}
          </div>
        </div>
      ) : null}
      <div
        className="avatar-fallback"
        style={{ background: badgeColor(name || letter), fontSize }}
      >
        {letter}
      </div>
    </div>
  );
}
