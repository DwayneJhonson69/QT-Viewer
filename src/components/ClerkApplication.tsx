import { ClerkProvider, useUser } from "@clerk/react";
import { shadcn } from "@clerk/ui/themes";
import "@clerk/ui/themes/shadcn.css";
import App from "@/App";
import { config } from "@/lib/config";
import type { AuthState } from "@/types";

function ClerkAuthBridge() {
  const { isLoaded, isSignedIn, user } = useUser();

  const auth: AuthState = {
    clerkEnabled: true,
    isLoaded,
    isSignedIn: Boolean(isSignedIn),
    isPaid: user?.publicMetadata?.paid === true,
    userEmail: user?.primaryEmailAddress?.emailAddress ?? null,
    refreshAccess: user
      ? async () => {
          await user.reload();
        }
      : null,
  };

  return <App auth={auth} />;
}

export default function ClerkApplication() {
  if (!config.clerkEnabled) {
    throw new Error("ClerkApplication requires a valid publishable key.");
  }

  return (
    <ClerkProvider
      publishableKey={config.clerkPublishableKey}
      appearance={{ theme: shadcn }}
    >
      <ClerkAuthBridge />
    </ClerkProvider>
  );
}
