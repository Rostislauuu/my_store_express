import { CircleCheckIcon, LogInIcon } from "lucide-react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { UI_PREVIEW_NOTE } from "@/shared/auth/auth.constants";
import { AuthLayout } from "@/layouts/auth-layout";
import { LoginForm } from "@/components/login/login-form";
import type { TLoginLocationState } from "@/shared/auth/auth.types";
import { safeRedirect } from "@/shared/auth/safe-redirect";

export const LoginPage = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const redirect = searchParams.get("redirect");
  const notice = (location.state as TLoginLocationState)?.notice;
  const registerHref = redirect ? `/register?${new URLSearchParams({ redirect })}` : "/register";

  const handleSuccess = () => {
    toast.success("Logged in", { description: UI_PREVIEW_NOTE });
    navigate(safeRedirect(redirect), { replace: true });
  };

  return (
    <AuthLayout
      icon={LogInIcon}
      title="Welcome back"
      description="Log in to see your cart and orders."
      footer={
        <p>
          New here?{" "}
          <Link to={registerHref} className="font-medium text-foreground underline underline-offset-4">
            Create an account
          </Link>
        </p>
      }
    >
      {notice && (
        <Alert>
          <CircleCheckIcon />
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      )}
      <LoginForm onSuccess={handleSuccess} />
    </AuthLayout>
  );
};
