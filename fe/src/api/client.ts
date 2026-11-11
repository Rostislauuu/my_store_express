import axios, { isAxiosError, type InternalAxiosRequestConfig } from "axios"

import { authKeys } from "./auth.keys"
import { queryClient } from "./query-client"

export const apiClient = axios.create({
  baseURL: import.meta.env.VITE_API_URL ?? "http://localhost:8000",
  // The session JWT lives in an httpOnly cookie.
  withCredentials: true,
})

export const AUTH_BASE_PATH = "/api/v1/auth"

// These answer 401 for their own reasons, so a refresh can't help them.
const NO_REFRESH_PATHS = ["/refresh", "/login", "/register"].map(
  (path) => `${AUTH_BASE_PATH}${path}`,
)

// One refresh at a time per tab: parallel 401s all wait for the same promise.
let refreshPromise: Promise<void> | null = null

const refreshSession = () => {
  refreshPromise ??= apiClient
    .post(`${AUTH_BASE_PATH}/refresh`)
    .then(() => undefined)
    .finally(() => {
      refreshPromise = null
    })
  return refreshPromise
}

const retriedRequests = new WeakSet<InternalAxiosRequestConfig>()

apiClient.interceptors.response.use(undefined, async (error: unknown) => {
  if (!isAxiosError(error) || !error.config) throw error

  const { config, response } = error
  const isUnauthenticated =
    response?.status === 401 &&
    response.data?.error?.code === "UNAUTHENTICATED"

  if (
    !isUnauthenticated ||
    retriedRequests.has(config) ||
    NO_REFRESH_PATHS.includes(config.url ?? "")
  ) {
    throw error
  }

  try {
    await refreshSession()
  } catch {
    // The session is over: guards and private layouts react to this.
    queryClient.setQueryData(authKeys.me, null)
    throw error
  }

  retriedRequests.add(config)
  return apiClient(config)
})
