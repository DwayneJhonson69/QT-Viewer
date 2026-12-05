import { lazy, Suspense, useState } from "react";
import { CheckCircle2, Clock, Crown, Lock, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { config } from "@/lib/config";
import type { AuthState } from "@/types";

const ClerkSignInPrompt = lazy(() => import("./ClerkSignInPrompt"));

interface SpineProGateProps {
  assetName: string;
  auth: AuthState;
  authError: string | null;
  onOpenTerms: () => void;
}

const PRO_FEATURES = [
  "Interactive Spine animation playback (versions 3.8, 4.0, 4.1, and 4.2)",
  "Animation and skin selectors with multi-page atlas support",
  "Play/pause, timeline scrubbing, and playback speed controls",
  "Debug rendering (bones, regions, meshes, bounds) and fullscreen view",
  "One-time payment — no recurring subscription",
];

export function SpineProGate({ assetName, auth, authError, onOpenTerms }: SpineProGateProps) {
  const [refreshing, setRefreshing] = useState(false);
  const [refreshNote, setRefreshNote] = useState<string | null>(null);
  const kofiButtonSrc = `${import.meta.env.BASE_URL}kofi-button.png`;

  const handleRefresh = async () => {
    if (!auth.refreshAccess) return;
    setRefreshing(true);
    setRefreshNote(null);
    try {
      await auth.refreshAccess();
      setRefreshNote("Checked account status. If you just paid, access may take a little while to activate.");
    } catch (error) {
      setRefreshNote(error instanceof Error ? error.message : "Could not refresh account status.");
    } finally {
      setRefreshing(false);
    }
  };

  if (auth.clerkEnabled && !auth.isLoaded) {
    return (
      <div className="center-state">
        <div className="preview-loading" role="status">
          <RefreshCw className="animate-spin" aria-hidden="true" size={18} />
          <span>Checking account access...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="pro-gate-scroll">
      <Card className="state-card pro-gate-card">
        <CardHeader>
          <div className="pro-gate-badges">
            <Badge variant="secondary">
              <Crown aria-hidden="true" size={12} />
              Twixie Pro
            </Badge>
            <Badge variant="outline">{config.proPriceLabel} one-time payment</Badge>
          </div>
          <CardTitle>Unlock Spine Animation Viewer</CardTitle>
          <CardDescription>
            Previewing <strong>{assetName}</strong> requires a signed-in Pro account. Raw <code>.skel</code>,{" "}
            <code>.atlas</code>, texture, mesh, audio, and ZIP exports stay free.
          </CardDescription>
        </CardHeader>

        <CardContent className="pro-gate-content">
          <ul className="pro-feature-list">
            {PRO_FEATURES.map((feature) => (
              <li key={feature}>
                <CheckCircle2 aria-hidden="true" size={15} />
                <span>{feature}</span>
              </li>
            ))}
          </ul>

          {!auth.clerkEnabled ? (
            <div className="pro-auth-box">
              <div className="pro-auth-status">
                <Lock aria-hidden="true" size={15} />
                <span>Sign-in is required before you can pay or play animations.</span>
              </div>
              {authError && <p className="pro-gate-note">{authError}</p>}
              <div className="kofi-locked-wrap" aria-disabled="true">
                <img src={kofiButtonSrc} alt="Ko-fi payment locked until authentication is configured" className="kofi-button-img is-disabled" />
              </div>
            </div>
          ) : !auth.isSignedIn ? (
            <div className="pro-auth-box">
              <div className="pro-auth-status">
                <Lock aria-hidden="true" size={15} />
                <span>You must be logged in to pay ({config.proPriceLabel} one-time) or play animations.</span>
              </div>
              <Suspense fallback={null}>
                <ClerkSignInPrompt />
              </Suspense>
              <div className="kofi-locked-wrap" title="Sign in first to unlock payment">
                <img
                  src={kofiButtonSrc}
                  alt="Sign in first to pay $4.99 on Ko-fi"
                  className="kofi-button-img is-disabled"
                />
                <span className="pro-gate-note">Sign in above first so access can be granted to your account.</span>
              </div>
            </div>
          ) : (
            <div className="pro-pay-box">
              <p className="pro-account-line">
                Signed in{auth.userEmail ? ` as ${auth.userEmail}` : ""}. Pay <strong>{config.proPriceLabel}</strong>{" "}
                (one-time) on Ko-fi to unlock the Spine animation viewer for this account:
              </p>
              <a
                href={config.kofiUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="kofi-link-btn"
                aria-label={`Pay ${config.proPriceLabel} one-time on Ko-fi to unlock Spine animations`}
              >
                <img src={kofiButtonSrc} alt="Pay $4.99 on Ko-fi" className="kofi-button-img" />
              </a>
              <div className="pro-refresh-row">
                <Button variant="outline" size="sm" onClick={() => void handleRefresh()} disabled={refreshing}>
                  <RefreshCw aria-hidden="true" className={refreshing ? "animate-spin" : undefined} />
                  {refreshing ? "Checking..." : "Refresh access"}
                </Button>
              </div>
              {refreshNote && <p className="pro-gate-note">{refreshNote}</p>}
            </div>
          )}

          <div className="pro-gate-footer">
            <p className="pro-timing-note">
              <Clock aria-hidden="true" size={13} />
              <span>Access may take some time to work after payment.</span>
            </p>
            <p className="pro-terms-line">
              By paying or using this feature, you agree to the{" "}
              <button type="button" className="terms-link-btn" onClick={onOpenTerms}>
                Terms and Conditions
              </button>{" "}
              (service may be turned off at any time with no liability to run forever).
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
