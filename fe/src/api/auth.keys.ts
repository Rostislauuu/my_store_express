// Separate from auth.ts so client.ts can use the keys without a circular import.
export const authKeys = {
  all: ["auth"] as const,
  me: ["auth", "me"] as const,
};
