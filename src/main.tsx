import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { config } from "./lib/config";
import type { AuthState } from "./types";
import "./index.css";

const ClerkApplication = lazy(() => import("./components/ClerkApplication"));

const publicAuthState: AuthState = {
  clerkEnabled: false,
  isLoaded: true,
  isSignedIn: false,
  isPaid: false,
  userEmail: null,
  refreshAccess: null,
};

const app = config.clerkEnabled ? (
  <Suspense fallback={<div className="startup-loading" role="status">Starting Twixie...</div>}>
    <ClerkApplication />
  </Suspense>
) : (
  <App auth={publicAuthState} />
);

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Missing #root element. Check the application HTML entry point.");
}

createRoot(rootElement).render(<StrictMode>{app}</StrictMode>);
