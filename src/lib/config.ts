export interface RawConfigEnv {
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY?: string;
  VITE_KOFI_URL?: string;
}

export interface AppConfig {
  clerkPublishableKey: string;
  clerkEnabled: boolean;
  clerkKeyError: string | null;
  kofiUrl: string;
  proPriceLabel: string;
}

const DEFAULT_KOFI_URL = "https://ko-fi.com/twixies";

export function resolveClerkProxyUrl(
  publishableKey: string,
  locationLike?: { hostname: string; origin: string },
): string | undefined {
  if (!publishableKey.startsWith("pk_live_") || !locationLike) {
    return undefined;
  }
  if (!locationLike.hostname.toLowerCase().endsWith(".vercel.app")) {
    return undefined;
  }
  return `${locationLike.origin}/__clerk`;
}

export function resolveConfig(env: RawConfigEnv): AppConfig {
  const clerkPublishableKey = env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY?.trim() ?? "";
  const clerkKeyError = !clerkPublishableKey
    ? "Set NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY to enable sign-in."
    : clerkPublishableKey.startsWith("pk_")
      ? null
      : "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY must begin with pk_.";

  const rawKofiUrl = env.VITE_KOFI_URL?.trim();
  const kofiUrl = rawKofiUrl && /^https:\/\//i.test(rawKofiUrl) ? rawKofiUrl : DEFAULT_KOFI_URL;

  return {
    clerkPublishableKey,
    clerkEnabled: clerkKeyError === null,
    clerkKeyError,
    kofiUrl,
    proPriceLabel: "$4.99",
  };
}

export const config: AppConfig = resolveConfig(import.meta.env ?? {});
