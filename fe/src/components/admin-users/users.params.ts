import { ROLES, type TRole } from "@/api/auth";

export const USERS_PAGE_SIZE = 5;

export type TUsersFilters = {
  search: string;
  role: TRole | null;
  page: number;
};

// Search, role and page live in the URL, so a filtered list can be shared and reloaded.
export const readUsersFilters = (params: URLSearchParams): TUsersFilters => {
  const role = params.get("role");
  const page = Number(params.get("page"));

  return {
    search: params.get("search") ?? "",
    role: ROLES.includes(role as TRole) ? (role as TRole) : null,
    page: Number.isInteger(page) && page > 0 ? page : 1,
  };
};
