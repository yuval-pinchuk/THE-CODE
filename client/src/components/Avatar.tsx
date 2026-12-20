import React, { useEffect, useState, type CSSProperties } from "react";
import {
  ANCHORS,
  showsFacial,
  type Anchor,
  type AvatarConfig,
} from "../../../shared/avatar";
import { avatarUrl, badgeColor, firstGrapheme, layerUrls } from "../avatar/layers";
import { paintBase } from "../avatar/recolor";

type Props = {
  avatar: AvatarConfig;
  name: string;
  size: number;
  /** Decorative beside a visible name: not announced. */
  decorative?: boolean;
  className?: string;
};

function anchorStyle(anchor: Anchor): CSSProperties {
  return {
    position: "absolute",
    left: anchor.x,
    top: anchor.y,
    width: 256,
    height: 256,
    transform: `translate(-50%, -50%) scale(${anchor.scale}) rotate(${anchor.rotation}deg)`,
    transformOrigin: "center center",
  };
}

export default function Avatar({ avatar, name, size, decorative = true, className }: Props) {
  const anchors = ANCHORS[avatar.base];
  const basePath = `bases/${avatar.base}${avatar.hat ? "_underhat" : ""}.webp`;
  const baseUrl = avatarUrl(basePath);
  const facial = showsFacial(avatar) ? avatar.facial : null;
  const [baseSrc, setBaseSrc] = useState(baseUrl);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const signature = JSON.stringify(avatar);
  const layerKey = layerUrls(avatar).join("|");

  useEffect(() => {
    let cancelled = false;
    setReady(false);
    setFailed(false);
    const urls = layerUrls(avatar);
    const images = urls.map(
      (url) =>
        new Promise<HTMLImageElement>((resolve, reject) => {
          const image = new Image();
          image.decoding = "async";
          image.onload = () => resolve(image);
          image.onerror = () => reject(new Error("avatar layer"));
          image.src = url;
        }),
    );
    Promise.all(images)
      .then((loaded) => {
        if (cancelled) return;
        const painted = paintBase(loaded[0], avatar);
        setBaseSrc(painted ?? baseUrl);
        setReady(true);
      })
      .catch(() => {
        if (cancelled) return;
        setFailed(true);
        setReady(false);
      });
    return () => {
      cancelled = true;
    };
  }, [avatar, baseUrl, layerKey, signature]);

  const letter = firstGrapheme(name);
  const fontSize = Math.max(12, Math.round(size * 0.42));

  return (
    <div
      className={`avatar-root${ready && !failed ? " is-ready" : ""}${className ? ` ${className}` : ""}`}
      style={{ width: size, height: size }}
      dir="ltr"
      data-base-src={baseUrl}
      data-facial={facial ?? ""}
      data-hat={avatar.hat ?? ""}
      data-avatar-size={size}
      aria-hidden={decorative ? true : undefined}
    >
      {!failed ? (
        <div className="avatar-stage" style={{ transform: `scale(${size / 256})` }}>
          <div className="avatar-clip">
            <div className="avatar-bg" />
            <img className="avatar-base" src={baseSrc} alt="" draggable={false} />
            {avatar.necklace ? (
              <img src={avatarUrl(`accessories/${avatar.necklace}.webp`)} alt="" draggable={false} style={anchorStyle(anchors.necklace)} />
            ) : null}
            {facial && anchors.facial ? (
              <img src={avatarUrl(`facial/${facial}.webp`)} alt="" draggable={false} style={anchorStyle(anchors.facial)} />
            ) : null}
            {avatar.earrings ? (
              <>
                <img
                  src={avatarUrl(`accessories/${avatar.earrings}_left.webp`)}
                  alt=""
                  draggable={false}
                  style={anchorStyle(anchors.earrings.left)}
                />
                <img
                  src={avatarUrl(`accessories/${avatar.earrings}_right.webp`)}
                  alt=""
                  draggable={false}
                  style={anchorStyle(anchors.earrings.right)}
                />
              </>
            ) : null}
            {avatar.glasses ? (
              <img src={avatarUrl(`accessories/${avatar.glasses}.webp`)} alt="" draggable={false} style={anchorStyle(anchors.glasses)} />
            ) : null}
          </div>
          {avatar.hat ? (
            <img
              className="avatar-hat"
              src={avatarUrl(`accessories/${avatar.hat}.webp`)}
              alt=""
              draggable={false}
              style={anchorStyle(anchors.hat)}
            />
          ) : null}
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
