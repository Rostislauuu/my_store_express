import { data, redirect, type LoaderFunctionArgs } from "react-router";

import { meQueryOptions, ROLE_RANK, type TRole } from "@/api/auth";
import { queryClient } from "@/api/query-client";

// The access token is an httpOnly cookie, so the browser can't look at it:
// only the API can say whether it's present and valid. GET /auth/me does that
// (refreshing once through the interceptor if the access token has expired).
const loadSignedInUser = async (request: Request) => {
  const user = await queryClient.fetchQuery(meQueryOptions).catch(() => {
    // The session couldn't be confirmed (API down, unexpected answer). Fail
    // closed: RouteErrorPage shows this as "log in to see this page".
    throw data(null, { status: 401 });
  });

  if (!user) {
    const { pathname, search } = new URL(request.url);
    throw redirect(`/login?${new URLSearchParams({ redirect: pathname + search })}`);
  }

  return user;
};

export const requireAuthLoader = ({ request }: LoaderFunctionArgs) => loadSignedInUser(request);

export const requireRoleLoader =
  (minimum: TRole) =>
  async ({ request }: LoaderFunctionArgs) => {
    const user = await loadSignedInUser(request);
    if (ROLE_RANK[user.role] < ROLE_RANK[minimum]) throw data(null, { status: 403 });
    return user;
  };

// Unknown paths go to the route error page as a 404.
export const notFoundLoader = () => {
  throw data(null, { status: 404 });
};
