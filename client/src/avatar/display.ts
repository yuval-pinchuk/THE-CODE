import { botAvatar, defaultAvatar, sanitizeAvatar, type AvatarConfig } from "../../../shared/avatar";

/** Avatar to paint for a seat. The local player keeps their saved config. */
export function displayedAvatar(input: {
  player?: { id?: string; isBot?: boolean; avatar?: unknown };
  entryAvatar?: unknown;
  selfId?: string | null;
  selfAvatar?: AvatarConfig | null;
}): AvatarConfig {
  if (input.player?.isBot) return botAvatar();
  if (input.selfAvatar && input.player?.id && input.player.id === input.selfId) {
    return sanitizeAvatar(input.selfAvatar);
  }
  if (input.player?.avatar) return sanitizeAvatar(input.player.avatar);
  if (input.entryAvatar) return sanitizeAvatar(input.entryAvatar);
  return defaultAvatar();
}
