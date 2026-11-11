import { ShoppingBagIcon } from "lucide-react";
import { Link, Outlet } from "react-router";
import { toast } from "sonner";

import { Toaster } from "@/components/ui/sonner";
import { AccountMenu } from "@/components/main-layout/account-menu";

export const MainLayout = () => (
  <div className="flex min-h-svh flex-col bg-linear-to-b from-primary/15 via-background to-secondary/40">
    <header className="sticky top-0 z-10 border-b bg-card/80 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-4 px-4">
        <Link to="/" className="flex items-center gap-2 font-semibold">
          <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <ShoppingBagIcon className="size-4" aria-hidden />
          </span>
          My Store
        </Link>
        <nav className="flex items-center gap-2">
          {/* Signed out until useMe() is wired up in the API step. */}
          <AccountMenu user={null} onLogOut={() => toast("Logged out")} />
        </nav>
      </div>
    </header>
    <Outlet />
    <Toaster position="top-center" />
  </div>
);
