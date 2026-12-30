const link =
  /^(?:https?:\/\/)?(?:www\.)?github\.com\/([a-z0-9][a-z0-9-]{0,38})\/([a-z0-9._-]{1,100}?)(?:\.git)?(?:[/?#].*)?$/i;

/** Returns "owner/repo" in lower case, or "" when the text is not a repository link. */
export function parseRepoLink(text: string): string {
  const match = text.trim().match(link);
  return match && !/^\.+$/.test(match[2])
    ? `${match[1]}/${match[2]}`.toLowerCase()
    : "";
}
