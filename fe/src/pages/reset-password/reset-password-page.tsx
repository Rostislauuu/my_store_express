import { useEffect, useState } from "react";
import { KeyRoundIcon, LinkIcon } from "lucide-react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";

import { Button } from "@/components/ui/button";
import type { TLoginLocationState } from "@/shared/auth/auth.types";
import { AuthLayout } from "@/layouts/auth-layout";
import { ResetPasswordForm } from "@/components/reset-password/reset-password-form";

export const ResetPasswordPage = () => {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [searchParams] = useSearchParams();
  // Read once: the token is removed from the address bar right after.
  const [token] = useState(() => searchParams.get("token"));

  useEffect(() => {
    if (searchParams.has("token")) navigate(pathname, { replace: true });
  }, [navigate, pathname, searchParams]);

  const handleSuccess = () => {
    const state: TLoginLocationState = {
      notice: "Password reset. Log in with your new password.",
    };
    navigate("/login", { replace: true, state });
  };

  if (!token) {
    return (
      <AuthLayout
        icon={LinkIcon}
        title="This link doesn't work"
        description="Reset links work once and expire after 1 hour. Request a new one to continue."
      >
        <Button asChild>
          <Link to="/forgot-password">Request a new link</Link>
        </Button>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      icon={KeyRoundIcon}
      title="Choose a new password"
      description="After this, log in with your new password."
    >
      <ResetPasswordForm token={token} onSuccess={handleSuccess} />
    </AuthLayout>
  );
};
