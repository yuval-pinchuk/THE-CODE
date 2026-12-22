/** Return a trimmed display name only when it is distinct from @handle. */
export function distinctDisplayName(
  displayName: string | null | undefined,
  handle: string | null | undefined,
): string | null {
  const name = typeof displayName === "string" ? displayName.trim() : "";
  if (!name) return null;
  const bareHandle =
    typeof handle === "string" ? handle.trim().replace(/^@/, "") : "";
  if (
    bareHandle &&
    name.replace(/^@/, "").toLowerCase() === bareHandle.toLowerCase()
  ) {
    return null;
  }
  return name;
}
