export const TARGET_ORIGIN = "https://twixies.vercel.app";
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
  return `${TARGET_ORIGIN}${path}${locationLike.search}${locationLike.hash}`;
}
