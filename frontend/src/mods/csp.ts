/**
 * The launcher page's Content-Security-Policy. index.html is shared with the
 * map and market pages, so the policy is added for the launcher view only.
 */
export function contentSecurityPolicy(modsBaseUrl: string): string {
  return [
    "default-src 'self'",
    "script-src 'self'",
    // Vue style bindings and the dev server's injected styles.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    `connect-src 'self'${modsBaseUrl ? " " + modsBaseUrl : ""}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
}

export function applyContentSecurityPolicy(modsBaseUrl: string) {
  const meta = document.createElement("meta");
  meta.httpEquiv = "Content-Security-Policy";
  meta.content = contentSecurityPolicy(modsBaseUrl);
  document.head.prepend(meta);
}
