import { SignInButton, SignUpButton } from "@clerk/react";
import { Button } from "@/components/ui/button";

export default function ClerkSignInPrompt() {
  return (
    <div className="pro-gate-auth-actions">
      <SignInButton mode="modal">
        <Button size="sm">Sign in to pay or play</Button>
      </SignInButton>
      <SignUpButton mode="modal">
        <Button variant="outline" size="sm">Create account</Button>
      </SignUpButton>
    </div>
  );
}
