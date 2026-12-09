/**
 * Which API this copy of the web app talks to (docs/ARCHITECTURE.md "Addresses").
 *
 * ONE Pages build is served on two addresses: the original `chinese-learning-2x9.pages.dev`
 * (Jerome's installed PWA, the hybrid Android and desktop apps, which load it) and the custom
 * domain `zh.jeromelanguage.com` (Dec 2026, for new users). The API answers on both its
 * workers.dev URL and `api.jeromelanguage.com`, so the page picks by its OWN host:
 * - a custom-domain page → the API on the same domain (same-site, reachable where *.workers.dev
 *   isn't);
 * - every other host (pages.dev, its previews, the wrappers) → the build's `VITE_API_URL`, i.e.
 *   exactly what it used before — nothing changes for an existing install;
 * - dev / E2E (no `VITE_API_URL`) → '' (Vite's /api proxy).
 * A future `es.jeromelanguage.com` is a new line here.
 */
export const API_BASE_BY_HOST: Readonly<Record<string, string>> = {
  'zh.jeromelanguage.com': 'https://api.jeromelanguage.com',
};

export function apiBaseFor(hostname: string | null | undefined, buildApiUrl: string | null | undefined): string {
  if (hostname && Object.prototype.hasOwnProperty.call(API_BASE_BY_HOST, hostname)) return API_BASE_BY_HOST[hostname];
  return buildApiUrl || '';
}
