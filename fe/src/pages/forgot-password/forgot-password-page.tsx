import { useState } from "react";
import { KeyRoundIcon, MailCheckIcon } from "lucide-react";
import { Link } from "react-router";

import { Button } from "@/components/ui/button";
import { AuthLayout } from "@/layouts/auth-layout";
import { ForgotPasswordForm } from "@/components/forgot-password/forgot-password-form";
import type { TForgotPasswordForm } from "@/components/forgot-password/forgot-password-form/forgot-password-form.schema";

const backToLogin = (
  <Link to="/login" className="font-medium text-foreground underline underline-offset-4">
    Back to log in
  </Link>
);

export const ForgotPasswordPage = () => {
  const [sentTo, setSentTo] = useState<string | null>(null);

  const handleSuccess = ({ email }: TForgotPasswordForm) => setSentTo(email);

  if (sentTo) {
    // The API answers 202 whether or not the account exists, so the copy can't confirm it either.
    return (
      <AuthLayout
        icon={MailCheckIcon}
        title="Check your inbox"
        description={
          <>
            If an account exists for <span className="font-medium text-foreground">{sentTo}</span>,
            we&apos;ve sent a reset link. It works for 1 hour.
          </>
        }
        footer={backToLogin}
      >
        <Button variant="outline" onClick={() => setSentTo(null)}>
          Use a different email
        </Button>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      icon={KeyRoundIcon}
      title="Forgot your password?"
      description="Enter your email and we'll send you a link to choose a new one."
      footer={backToLogin}
    >
      <ForgotPasswordForm onSuccess={handleSuccess} />
    </AuthLayout>
  );
};
