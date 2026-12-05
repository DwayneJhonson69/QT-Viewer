import { ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

interface GitHubPagesNoticeProps {
  targetUrl: string;
}

export function GitHubPagesNotice({ targetUrl }: GitHubPagesNoticeProps) {
  return (
    <div className="terms-backdrop" role="presentation">
      <Card
        className="state-card pro-gate-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="gh-pages-move-title"
      >
        <CardHeader>
          <div className="welcome-mark">
            <img
              src={`${import.meta.env.BASE_URL}Glossy%20Twixie%20Cube%20Mascot%20Logo.png`}
              alt=""
            />
          </div>
          <CardTitle id="gh-pages-move-title">Twixie has moved</CardTitle>
          <CardDescription>
            The app is now at{" "}
            <a href={targetUrl} className="terms-link-btn">
              {targetUrl}
            </a>
            .
          </CardDescription>
        </CardHeader>
        <CardContent className="pro-gate-content">
          <p className="pro-account-line">
            All of your accounts, Pro access, and everything works as it is.
          </p>
          <div>
            <Button asChild>
              <a href={targetUrl}>
                <ExternalLink aria-hidden="true" />
                Go there
              </a>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
