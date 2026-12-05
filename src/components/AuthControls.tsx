import { lazy, Suspense } from "react";
import { ShieldAlert } from "lucide-react";

const ClerkAuthButtons = lazy(() => import("./ClerkAuthButtons"));

interface AuthControlsProps {
  error: string | null;
}

export function AuthControls({ error }: AuthControlsProps) {
  if (error) {
    return (
      <details className="auth-setup">
        <summary aria-label={error}>
          <ShieldAlert aria-hidden="true" size={15} />
          <span>Auth setup</span>
        </summary>
        <p>{error}</p>
      </details>
    );
  }

  return (
    <Suspense fallback={<span className="auth-loading" aria-label="Loading account controls" />}>
      <ClerkAuthButtons />
    </Suspense>
  );
}
