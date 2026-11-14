import { queryOptions, useQuery } from "@tanstack/react-query";
import { isAxiosError } from "axios";

import { authKeys } from "./auth.keys";
import { AUTH_BASE_PATH, apiClient } from "./client";
import { queryClient } from "./query-client";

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

// Session state. Sign-in must write the user into the me query, or
// requireAuthLoader still sees the cached null and sends them back to log in.
export const setSignedInUser = (user: TApiUser) => queryClient.setQueryData(authKeys.me, user);

// Drops everything cached for the previous user (admin lists, later the cart),
// then marks the tab signed out. PrivateLayout reacts to the null. Reset rather
// than remove, so queries still on screen refetch instead of hanging.
export const clearSession = () => {
  queryClient.setQueryData(authKeys.me, null);
  return queryClient.resetQueries({ predicate: (query) => query.queryKey[0] !== authKeys.all[0] });
};

type TUserResponse = { user: TApiUser };
type TMessageResponse = { message: string };

const path = (endpoint: string) => `${AUTH_BASE_PATH}${endpoint}`;

// Request bodies, named as AUTH_DFA section 7 and the API's validators name them.
export type TRegisterBody = { name: string; email: string; password: string };
export type TLoginBody = { email: string; password: string };
export type TChangePasswordBody = { currentPassword: string; newPassword: string };
export type TResetPasswordBody = { token: string; newPassword: string };
export type TChangeEmailBody = { newEmail: string; password: string };

export const register = (body: TRegisterBody) =>
  apiClient.post<TUserResponse>(path("/register"), body).then(({ data }) => data.user);

export const login = (body: TLoginBody) =>
  apiClient.post<TUserResponse>(path("/login"), body).then(({ data }) => data.user);

export const logout = () => apiClient.post(path("/logout")).then(() => undefined);

export const changePassword = (body: TChangePasswordBody) =>
  apiClient.put<TUserResponse>(path("/password"), body).then(({ data }) => data.user);

export const deleteAccount = (password: string) =>
  apiClient.delete(path("/account"), { data: { password } }).then(() => undefined);

export const verifyEmail = (token: string) =>
  apiClient.post(path("/email/verify"), { token }).then(() => undefined);

export const resendVerification = () =>
  apiClient.post<TMessageResponse>(path("/email/verify/resend")).then(({ data }) => data.message);

export const forgotPassword = (email: string) =>
  apiClient.post<TMessageResponse>(path("/password/forgot"), { email }).then(({ data }) => data.message);

export const resetPassword = (body: TResetPasswordBody) =>
  apiClient.post(path("/password/reset"), body).then(() => undefined);

export const changeEmail = (body: TChangeEmailBody) =>
  apiClient.post<TMessageResponse>(path("/email/change"), body).then(({ data }) => data.message);

export const confirmEmailChange = (token: string) =>
  apiClient.post(path("/email/change/confirm"), { token }).then(() => undefined);
