import { ShoppingBagIcon } from "lucide-react";
import { Link, Outlet, useNavigate } from "react-router";
import { toast } from "sonner";

import { clearSession, logout, useMe } from "@/api/auth";
import { Toaster } from "@/components/ui/sonner";
import { AccountMenu } from "@/components/main-layout/account-menu";
import { CartBadge } from "@/components/main-layout/cart-badge";
import { VerifyEmailBanner } from "@/components/main-layout/verify-email-banner";
import { useResendVerification } from "@/shared/auth/use-resend-verification";

export const MainLayout = () => {
  const navigate = useNavigate();
  // While the session is unknown (first load) or the check failed, show the signed-out header.
  const { data: user = null } = useMe();
  const resend = useResendVerification();

  const handleLogOut = async () => {
    try {
      await logout();
    } catch {
      // The cookies may survive a failed call, but this tab still forgets the user.
      toast.warning("We couldn't reach the store, so you may still be logged in on the server.");
    }
    // Leave any private page first, so PrivateLayout doesn't send you to the login page.
    // flushSync commits the navigation now; as a transition, the session update would render first.
    await navigate("/", { replace: true, flushSync: true });
    clearSession();
    toast.success("Logged out");
  };

  return (
    <div className="flex min-h-svh flex-col bg-linear-to-b from-primary/15 via-background to-secondary/40">
      <header className="sticky top-0 z-10 border-b bg-card/80 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-4 px-4">
          <Link to="/" className="flex shrink-0 items-center gap-2 font-semibold whitespace-nowrap">
            <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <ShoppingBagIcon className="size-4" aria-hidden />
            </span>
            {/* Icon only at phone width, so the cart link and account menu fit. */}
            <span className="sr-only sm:not-sr-only">My Store</span>
          </Link>
          <nav className="flex items-center gap-2">
            {user && <CartBadge />}
            <AccountMenu user={user} onLogOut={handleLogOut} />
          </nav>
        </div>
        {user && !user.emailVerified && (
          <VerifyEmailBanner onResend={() => resend.mutate()} isResending={resend.isPending} />
        )}
      </header>
      <Outlet />
      <Toaster position="top-center" />
    </div>
  );
};
