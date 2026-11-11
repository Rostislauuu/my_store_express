import { useState } from "react";
import { useSearchParams } from "react-router";
import { toast } from "sonner";

import { ROLE_LABELS, useMe, type TApiAdminUser, type TApiAdminUsersPage, type TRole } from "@/api/auth";
import { MOCK_ADMIN_USERS } from "@/api/auth.mock";
import { Card, CardContent } from "@/components/ui/card";
import { QueryState } from "@/shared/query-state";
import { UsersFilters } from "@/components/admin-users/users-filters";
import { UsersPagination } from "@/components/admin-users/users-pagination";
import { UsersTable } from "@/components/admin-users/users-table";
import { readUsersFilters, USERS_PAGE_SIZE } from "@/components/admin-users/users.params";

// UI only: stands in for GET /admin/users until the API step adds useAdminUsers(params).
const filterMockUsers = (
  users: TApiAdminUser[],
  { search, role, page }: ReturnType<typeof readUsersFilters>,
): TApiAdminUsersPage => {
  const term = search.trim().toLowerCase();
  const matching = users.filter(
    (user) =>
      (!role || user.role === role) &&
      (!term || user.name.toLowerCase().includes(term) || user.email.includes(term)),
  );
  const start = (page - 1) * USERS_PAGE_SIZE;

  return {
    items: matching.slice(start, start + USERS_PAGE_SIZE),
    page,
    pageSize: USERS_PAGE_SIZE,
    total: matching.length,
  };
};

export const AdminUsersPage = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { data: me } = useMe();
  const filters = readUsersFilters(searchParams);
  const [roleOverrides, setRoleOverrides] = useState<Record<number, TRole>>({});
  const [rowErrors, setRowErrors] = useState<Record<number, string>>({});

  const users = MOCK_ADMIN_USERS.map((user) => ({ ...user, role: roleOverrides[user.id] ?? user.role }));
  const result = { data: filterMockUsers(users, filters), isError: false };

  const setParam = (key: "search" | "role" | "page", value: string | null) =>
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (value) next.set(key, value);
        else next.delete(key);
        // A new search or role filter starts again from the first page.
        if (key !== "page") next.delete("page");
        return next;
      },
      { replace: key === "search" },
    );

  const hrefFor = (page: number) => {
    const next = new URLSearchParams(searchParams);
    next.set("page", String(page));
    return `?${next}`;
  };

  const handleRoleChange = (user: TApiAdminUser, role: TRole) => {
    // The API step sets rowErrors from 409 CANNOT_CHANGE_OWN_ROLE / LAST_ADMIN.
    setRowErrors(({ [user.id]: _cleared, ...rest }) => rest);
    setRoleOverrides((previous) => ({ ...previous, [user.id]: role }));
    toast.success(`${user.name} is now ${ROLE_LABELS[role].toLowerCase()}`, {
      description: "It applies on their next request. UI preview: nothing was sent to the API.",
    });
  };

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-8 sm:py-12">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Users</h1>
        <p className="text-muted-foreground">Find people and change what they can do in the store.</p>
      </div>

      <UsersFilters
        filters={filters}
        onSearchChange={(search) => setParam("search", search)}
        onRoleChange={(role) => setParam("role", role)}
      />

      <Card className="py-0">
        <CardContent className="px-0">
          <QueryState
            query={result}
            isEmpty={(data) => data.items.length === 0}
            emptyMessage={<span className="block p-6 text-center">No users match these filters.</span>}
          >
            {(data) => (
              <UsersTable
                users={data.items}
                currentUserId={me?.id ?? null}
                rowErrors={rowErrors}
                onRoleChange={handleRoleChange}
              />
            )}
          </QueryState>
        </CardContent>
      </Card>

      <UsersPagination
        page={filters.page}
        pageSize={USERS_PAGE_SIZE}
        total={result.data.total}
        hrefFor={hrefFor}
        onPageChange={(page) => setParam("page", String(page))}
      />
    </main>
  );
};
