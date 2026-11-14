import { MailWarningIcon } from "lucide-react";

import { Button } from "@/components/ui/button";

type TVerifyEmailBannerProps = { onResend: () => void; isResending?: boolean };

export const VerifyEmailBanner = ({ onResend, isResending = false }: TVerifyEmailBannerProps) => (
  <div role="status" className="border-b bg-accent text-accent-foreground">
    <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-sm">
      <MailWarningIcon className="size-4 shrink-0" aria-hidden />
      <p className="flex-1">Verify your email to check out. We sent you a link when you signed up.</p>
      <Button variant="outline" size="sm" onClick={onResend} disabled={isResending}>
        Resend link
      </Button>
    </div>
  </div>
);
