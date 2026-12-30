/**
 * A catalog's homepage is shown only when it is on github.com under the same
 * owner as the repository, so it cannot lead somewhere else under the mod's name.
 */
export function ownHomepage(url: string | undefined, repo: string): string {
  if (!url) return "";
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return "";
  }
  const owner = repo.split("/")[0].toLowerCase();
  return parsed.protocol === "https:" &&
    parsed.host === "github.com" &&
    !parsed.username &&
    !parsed.password &&
    parsed.pathname.toLowerCase().startsWith(`/${owner}/`)
    ? parsed.href
    : "";
}
