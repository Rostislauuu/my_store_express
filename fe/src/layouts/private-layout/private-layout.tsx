import { Navigate, Outlet, useLocation } from "react-router";

import { useMe } from "@/api/auth";

// requireAuthLoader blocks entry. This covers a session that ends while the
// page is open (logout in another tab, failed refresh), which sets me to null.
export const PrivateLayout = () => {
  const { data: user } = useMe();
  const { pathname, search } = useLocation();

  if (user === null) {
    return <Navigate to={`/login?${new URLSearchParams({ redirect: pathname + search })}`} replace />;
  }

  return <Outlet />;
};
