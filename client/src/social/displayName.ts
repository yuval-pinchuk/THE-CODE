/** Strip a leading @ so identity is always stored/compared bare. */
export function bareHandle(handle: string | null | undefined): string {
  return typeof handle === "string" ? handle.trim().replace(/^@+/, "") : "";
}

/** Return a trimmed display name only when it is distinct from @handle. */
export function distinctDisplayName(
  displayName: string | null | undefined,
  handle: string | null | undefined,
): string | null {
  const name = typeof displayName === "string" ? displayName.trim() : "";
  if (!name) return null;
  const handleBare = bareHandle(handle);
  if (handleBare && bareHandle(name).toLowerCase() === handleBare.toLowerCase()) {
    return null;
  }
  return name;
}
