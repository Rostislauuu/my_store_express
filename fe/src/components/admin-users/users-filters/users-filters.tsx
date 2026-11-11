import { SearchIcon } from "lucide-react";

import { ROLE_LABELS, ROLES, type TRole } from "@/api/auth";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { TUsersFilters } from "@/components/admin-users/users.params";

const ALL_ROLES = "all";

type TUsersFiltersProps = {
  filters: TUsersFilters;
  onSearchChange: (search: string) => void;
  onRoleChange: (role: TRole | null) => void;
};

export const UsersFilters = ({ filters, onSearchChange, onRoleChange }: TUsersFiltersProps) => (
  <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
    <div className="flex flex-1 flex-col gap-2">
      <Label htmlFor="users-search">Search</Label>
      <div className="relative">
        <SearchIcon
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          id="users-search"
          type="search"
          placeholder="Name or email"
          className="pl-8"
          value={filters.search}
          onChange={(event) => onSearchChange(event.target.value)}
          data-testid="users-search-input"
        />
      </div>
    </div>
    <div className="flex flex-col gap-2 sm:w-44">
      <Label htmlFor="users-role">Role</Label>
      <Select
        value={filters.role ?? ALL_ROLES}
        onValueChange={(value) => onRoleChange(value === ALL_ROLES ? null : (value as TRole))}
      >
        <SelectTrigger id="users-role" className="w-full" data-testid="users-role-filter">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL_ROLES}>All roles</SelectItem>
          {ROLES.map((role) => (
            <SelectItem key={role} value={role}>
              {ROLE_LABELS[role]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  </div>
);
