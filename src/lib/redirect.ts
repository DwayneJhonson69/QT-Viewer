export const NETLIFY_ORIGIN = "https://twixies.netlify.app";
export const GITHUB_PAGES_HOST = "dwaynejhonson69.github.io";

interface LocationLike {
  hostname: string;
  pathname: string;
  search: string;
  hash: string;
}

export function getNetlifyRedirectUrl(locationLike: LocationLike): string | null {
  if (locationLike.hostname.toLowerCase() !== GITHUB_PAGES_HOST) {
    return null;
  }

  const normalizedPath = locationLike.pathname.replace(/^\/twixie(?=\/|$)/i, "") || "/";
  const path = normalizedPath.startsWith("/") ? normalizedPath : `/${normalizedPath}`;
  return `${NETLIFY_ORIGIN}${path}${locationLike.search}${locationLike.hash}`;
}
