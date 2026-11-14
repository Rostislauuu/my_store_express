import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router";
import { toast } from "sonner";

import { adminUsersKeys, changeUserRole, useAdminUsers } from "@/api/admin-users";
import { getApiErrorMessage } from "@/api/apply-server-errors";
import { ROLE_LABELS, useMe, type TApiAdminUser, type TRole } from "@/api/auth";
import { Card, CardContent } from "@/components/ui/card";
import { QueryState } from "@/shared/query-state";
import { useDebouncedValue } from "@/shared/use-debounced-value";
import { UsersFilters } from "@/components/admin-users/users-filters";
import { UsersPagination } from "@/components/admin-users/users-pagination";
import { UsersTable } from "@/components/admin-users/users-table";
import { readUsersFilters, USERS_PAGE_SIZE } from "@/components/admin-users/users.params";

type TRoleChange = { user: TApiAdminUser; role: TRole };

export const AdminUsersPage = () => {
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const { data: me } = useMe();
  const filters = readUsersFilters(searchParams);
  const [rowErrors, setRowErrors] = useState<Record<number, string>>({});

  // The URL updates on every keystroke; the request waits until typing pauses.
  const search = useDebouncedValue(filters.search, 300);
  const users = useAdminUsers({ ...filters, search, pageSize: USERS_PAGE_SIZE });

  // Not optimistic: the select shows the new role once the API has saved it.
  const roleMutation = useMutation({
    mutationFn: ({ user, role }: TRoleChange) => changeUserRole(user.id, role),
    onSuccess: (updated) => {
      toast.success(`${updated.name} is now ${ROLE_LABELS[updated.role].toLowerCase()}`, {
        description: "It applies on their next request.",
      });
      return queryClient.invalidateQueries({ queryKey: adminUsersKeys.all });
    },
    // CANNOT_CHANGE_OWN_ROLE, LAST_ADMIN, or the user is gone: shown on the row.
    onError: (error, { user }) => setRowErrors((previous) => ({ ...previous, [user.id]: getApiErrorMessage(error) })),
  });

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
    setRowErrors(({ [user.id]: _cleared, ...rest }) => rest);
    roleMutation.mutate({ user, role });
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
            query={users}
            isEmpty={(data) => data.items.length === 0}
            emptyMessage={<span className="block p-6 text-center">No users match these filters.</span>}
            errorMessage="We couldn't load the users."
          >
            {(data) => (
              <UsersTable
                users={data.items}
                currentUserId={me?.id ?? null}
                rowErrors={rowErrors}
                pendingUserId={roleMutation.isPending ? roleMutation.variables.user.id : null}
                onRoleChange={handleRoleChange}
              />
            )}
          </QueryState>
        </CardContent>
      </Card>

      {users.data && (
        <UsersPagination
          page={filters.page}
          pageSize={USERS_PAGE_SIZE}
          total={users.data.total}
          hrefFor={hrefFor}
          onPageChange={(page) => setParam("page", String(page))}
        />
      )}
    </main>
  );
};
