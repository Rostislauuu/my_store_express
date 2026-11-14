import { keepPreviousData, queryOptions, useQuery } from "@tanstack/react-query";

import type { TApiAdminUser, TApiAdminUsersPage, TRole } from "./auth";
import { apiClient } from "./client";

const BASE_PATH = "/api/v1/admin/users";

export type TAdminUsersParams = {
  search: string;
  role: TRole | null;
  page: number;
  pageSize: number;
};

export const adminUsersKeys = {
  all: ["admin-users"] as const,
  list: (params: TAdminUsersParams) => ["admin-users", "list", params] as const,
};

export const fetchAdminUsers = ({ search, role, page, pageSize }: TAdminUsersParams) =>
  apiClient
    .get<TApiAdminUsersPage>(BASE_PATH, {
      // Empty filters are left out rather than sent as "".
      params: { search: search.trim() || undefined, role: role ?? undefined, page, pageSize },
    })
    .then(({ data }) => data);

export const changeUserRole = (id: number, role: TRole) =>
  apiClient.patch<{ user: TApiAdminUser }>(`${BASE_PATH}/${id}/role`, { role }).then(({ data }) => data.user);

export const adminUsersQueryOptions = (params: TAdminUsersParams) =>
  queryOptions({
    queryKey: adminUsersKeys.list(params),
    queryFn: () => fetchAdminUsers(params),
    // Keeps the current page on screen while the next one loads.
    placeholderData: keepPreviousData,
  });

export const useAdminUsers = (params: TAdminUsersParams) => useQuery(adminUsersQueryOptions(params));
