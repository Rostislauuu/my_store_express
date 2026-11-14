import { UserPlusIcon } from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";

import type { TApiUser } from "@/api/auth";
import { AuthLayout } from "@/layouts/auth-layout";
import { RegisterForm } from "@/components/register/register-form";
import { safeRedirect } from "@/shared/auth/safe-redirect";

export const RegisterPage = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const redirect = searchParams.get("redirect");
  const loginHref = redirect ? `/login?${new URLSearchParams({ redirect })}` : "/login";

  const handleSuccess = ({ email }: TApiUser) => {
    toast.success("Welcome to My Store", { description: `We've sent a verification link to ${email}.` });
    navigate(safeRedirect(redirect), { replace: true });
  };

  return (
    <AuthLayout
      icon={UserPlusIcon}
      title="Create your account"
      description="Save your cart and check out faster."
      footer={
        <p>
          Already have an account?{" "}
          <Link to={loginHref} className="font-medium text-foreground underline underline-offset-4">
            Log in
          </Link>
        </p>
      }
    >
      <RegisterForm onSuccess={handleSuccess} />
    </AuthLayout>
  );
};
