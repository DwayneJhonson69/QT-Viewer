import {
  ClerkLoaded,
  ClerkLoading,
  Show,
  SignInButton,
  SignOutButton,
  SignUpButton,
  UserButton,
  useUser,
} from "@clerk/react";
import { Crown, LogOut } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

function PaidAccountBadge() {
  const { user } = useUser();
  if (user?.publicMetadata?.paid !== true) return null;

  return (
    <Badge className="pro-account-badge" variant="secondary" title="Spine Animation Viewer unlocked">
      <Crown aria-hidden="true" size={12} />
      Pro
    </Badge>
  );
}

export default function ClerkAuthButtons() {
  return (
    <div className="auth-controls" aria-label="Account controls">
      <ClerkLoading>
        <span className="auth-loading" aria-label="Loading account controls" />
      </ClerkLoading>
      <ClerkLoaded>
        <Show when="signed-out">
          <SignInButton mode="modal">
            <Button variant="ghost" size="sm">Sign in</Button>
          </SignInButton>
          <SignUpButton mode="modal">
            <Button size="sm">Sign up</Button>
          </SignUpButton>
        </Show>
        <Show when="signed-in">
          <PaidAccountBadge />
          <UserButton appearance={{ elements: { avatarBox: "size-8" } }} />
          <SignOutButton redirectUrl={import.meta.env.BASE_URL}>
            <Button variant="outline" size="sm" aria-label="Sign out">
              <LogOut aria-hidden="true" />
              Sign out
            </Button>
          </SignOutButton>
        </Show>
      </ClerkLoaded>
    </div>
  );
}
