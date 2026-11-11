// UI preview data. Delete this file once the auth endpoints are wired up.
import type { TApiAdminUser } from "./auth";

const people: Array<[string, string, TApiAdminUser["role"], boolean]> = [
  ["Ana Novak", "ana@example.com", "admin", false],
  ["Marta Kim", "marta@example.com", "staff", true],
  ["Leo Brandt", "leo@example.com", "staff", true],
  ["Ben Ortiz", "ben@example.com", "customer", true],
  ["Chloe Martin", "chloe@example.com", "customer", true],
  ["Dev Patel", "dev@example.com", "customer", false],
  ["Eva Rossi", "eva@example.com", "customer", true],
  ["Farid Haddad", "farid@example.com", "customer", true],
  ["Grace Liu", "grace@example.com", "admin", true],
  ["Hugo Silva", "hugo@example.com", "customer", false],
  ["Iris Berg", "iris@example.com", "customer", true],
  ["Jonas Weber", "jonas@example.com", "customer", true],
];

export const MOCK_ADMIN_USERS: TApiAdminUser[] = people.map(
  ([name, email, role, emailVerified], index) => ({
    id: index + 1,
    name,
    email,
    role,
    emailVerified,
    createdAt: new Date(Date.UTC(2026, 8, 2 + index * 5, 9, 15)).toISOString(),
    lastLoginAt:
      index % 4 === 3
        ? null
        : new Date(Date.UTC(2026, 10, 10 - index, 8 + index, 5)).toISOString(),
  }),
);
