import { CloudOffIcon, CompassIcon, LockIcon } from "lucide-react";
import { isRouteErrorResponse, Link, useLocation, useRevalidator, useRouteError } from "react-router";

import { AccessDenied } from "@/components/guards/access-denied";
import { Button } from "@/components/ui/button";
import { AuthLayout } from "@/layouts/auth-layout";

export const RouteErrorPage = () => {
  const error = useRouteError();
  const revalidator = useRevalidator();
  const { pathname, search } = useLocation();
  const status = isRouteErrorResponse(error) ? error.status : null;

  if (status === 401) {
    const loginHref = `/login?${new URLSearchParams({ redirect: pathname + search })}`;
    return (
      <AuthLayout
        icon={LockIcon}
        title="You don't have access to this page"
        description="Log in to your account to continue. We'll bring you back here afterwards."
      >
        <Button asChild>
          <Link to={loginHref}>Log in</Link>
        </Button>
      </AuthLayout>
    );
  }

  if (status === 403) {
    return (
      <main className="flex flex-1 items-start justify-center px-4 py-10 sm:py-16">
        <AccessDenied />
      </main>
    );
  }

  if (status === 404) {
    return (
      <AuthLayout icon={CompassIcon} title="Page not found" description="The link may be old, or the page has moved.">
        <Button asChild>
          <Link to="/">Go to the home page</Link>
        </Button>
      </AuthLayout>
    );
  }

  // Anything else that broke while loading a route.
  return (
    <AuthLayout
      icon={CloudOffIcon}
      title="We couldn't load this page"
      description="We couldn't reach the store just now. Check your connection and try again."
    >
      <Button onClick={() => revalidator.revalidate()} disabled={revalidator.state === "loading"}>
        Try again
      </Button>
    </AuthLayout>
  );
};
