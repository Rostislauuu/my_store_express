import { queryOptions, useQuery } from "@tanstack/react-query";
import { isAxiosError } from "axios";

import { authKeys } from "./auth.keys";
import { AUTH_BASE_PATH, apiClient } from "./client";

export { authKeys };

// Shapes from .docs/AUTH_DFA.md section 7.

export type TRole = "customer" | "staff" | "admin";

export const ROLE_LABELS: Record<TRole, string> = {
  customer: "Customer",
  staff: "Staff",
  admin: "Admin",
};

export const ROLES = Object.keys(ROLE_LABELS) as TRole[];

// customer < staff < admin, the same ranking the API's requireRole uses.
export const ROLE_RANK: Record<TRole, number> = { customer: 0, staff: 1, admin: 2 };

export type TApiUser = {
  id: number;
  email: string;
  name: string;
  role: TRole;
  emailVerified: boolean;
  createdAt: string;
};

export type TApiAdminUser = TApiUser & { lastLoginAt: string | null };

export type TApiAdminUsersPage = {
  items: TApiAdminUser[];
  page: number;
  pageSize: number;
  total: number;
};

// null means "not signed in". Any other failure (API down, 5xx) stays an error.
export const getMe = async (): Promise<TApiUser | null> => {
  try {
    const { data } = await apiClient.get<{ user: TApiUser }>(`${AUTH_BASE_PATH}/me`);
    return data.user;
  } catch (error) {
    if (isAxiosError(error) && error.response?.status === 401) return null;
    throw error;
  }
};

export const meQueryOptions = queryOptions({
  queryKey: authKeys.me,
  queryFn: getMe,
  staleTime: 5 * 60 * 1000,
  retry: false,
});

export const useMe = () => useQuery(meQueryOptions);
