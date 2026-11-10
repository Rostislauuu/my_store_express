import { useQuery } from "@tanstack/react-query"

import { apiClient } from "./client"

export type Health = {
  status: "ok"
  uptimeSeconds: number
  serverNow: string
}

export async function getHealth() {
  const { data } = await apiClient.get<Health>("/health")
  return data
}

export function useHealth() {
  return useQuery({ queryKey: ["health"], queryFn: getHealth, staleTime: 0 })
}
