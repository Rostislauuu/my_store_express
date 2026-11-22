import { LogOutIcon, PackageIcon, UserIcon, UsersIcon } from "lucide-react";
import { Link } from "react-router";

import { ROLE_RANK, type TApiUser } from "@/api/auth";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

type TAccountMenuProps = {
  user: TApiUser | null;
  onLogOut: () => void;
};

export const AccountMenu = ({ user, onLogOut }: TAccountMenuProps) => {
  if (!user) {
    return (
      <div className="flex items-center gap-2">
        <Button asChild variant="ghost" size="sm">
          <Link to="/login">Log in</Link>
        </Button>
        <Button asChild size="sm">
          <Link to="/register">Register</Link>
        </Button>
      </div>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="max-w-48 gap-2">
          <span
            aria-hidden
            className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary text-[0.625rem] font-semibold text-primary-foreground"
          >
            {user.name.charAt(0).toUpperCase()}
          </span>
          <span className="truncate">{user.name}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="flex flex-col">
          <span className="truncate">{user.name}</span>
          <span className="truncate text-xs font-normal text-muted-foreground">{user.email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem asChild>
            <Link to="/account">
              <UserIcon />
              Account
            </Link>
          </DropdownMenuItem>
          {ROLE_RANK[user.role] >= ROLE_RANK.staff && (
            <DropdownMenuItem asChild>
              <Link to="/staff/products">
                <PackageIcon />
                Items
              </Link>
            </DropdownMenuItem>
          )}
          {user.role === "admin" && (
            <DropdownMenuItem asChild>
              <Link to="/admin/users">
                <UsersIcon />
                Users
              </Link>
            </DropdownMenuItem>
          )}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onLogOut}>
          <LogOutIcon />
          Log out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
