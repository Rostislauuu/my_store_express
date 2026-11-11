import { QueryClient } from "@tanstack/react-query";

// Lives in api/ so the Axios interceptor and route loaders can reach it without importing app/.
export const queryClient = new QueryClient();
