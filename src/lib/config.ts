export interface RawConfigEnv {
  VITE_CLERK_PUBLISHABLE_KEY?: string;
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

export function resolveConfig(env: RawConfigEnv): AppConfig {
  const clerkPublishableKey =
    env.VITE_CLERK_PUBLISHABLE_KEY?.trim() ||
    env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY?.trim() ||
    "";
  const clerkKeyError = !clerkPublishableKey
    ? "Set VITE_CLERK_PUBLISHABLE_KEY or NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY to enable sign-in."
    : clerkPublishableKey.startsWith("pk_")
      ? null
      : "Clerk publishable key must begin with pk_.";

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
