import { createBrowserRouter } from "react-router"

import { notFoundLoader, requireAuthLoader, requireRoleLoader } from "@/app/loaders"
import { PageSkeleton } from "@/components/page-skeleton"
import { MainLayout } from "@/layouts/main-layout"
import { PrivateLayout } from "@/layouts/private-layout"
import { AccountPage } from "@/pages/account"
import { AdminUsersPage } from "@/pages/admin-users"
import { CatalogPage } from "@/pages/catalog"
import { ConfirmEmailChangePage } from "@/pages/confirm-email-change"
import { ForgotPasswordPage } from "@/pages/forgot-password"
import { LoginPage } from "@/pages/login"
import { RegisterPage } from "@/pages/register"
import { ResetPasswordPage } from "@/pages/reset-password"
import { RouteErrorPage } from "@/pages/route-error"
import { VerifyEmailPage } from "@/pages/verify-email"

export const router = createBrowserRouter([
  {
    element: <MainLayout />,
    children: [
      {
        // Pathless, so loader errors (403, 404, API down) render inside the header shell.
        errorElement: <RouteErrorPage />,
        children: [
          { path: "/", element: <CatalogPage /> },
          { path: "/login", element: <LoginPage /> },
          { path: "/register", element: <RegisterPage /> },
          { path: "/forgot-password", element: <ForgotPasswordPage /> },
          { path: "/reset-password", element: <ResetPasswordPage /> },
          { path: "/verify-email", element: <VerifyEmailPage /> },
          { path: "/confirm-email-change", element: <ConfirmEmailChangePage /> },
          {
            // Every private route goes in here: no session, no render.
            element: <PrivateLayout />,
            loader: requireAuthLoader,
            hydrateFallbackElement: <PageSkeleton />,
            children: [
              { path: "/account", element: <AccountPage /> },
              {
                loader: requireRoleLoader("admin"),
                children: [{ path: "/admin/users", element: <AdminUsersPage /> }],
              },
            ],
          },
          // The element never renders (the loader always throws a 404); it only marks the route as a page.
          { path: "*", loader: notFoundLoader, element: <></> },
        ],
      },
    ],
  },
])
