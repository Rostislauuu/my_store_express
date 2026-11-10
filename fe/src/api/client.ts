import axios from "axios"

export const apiClient = axios.create({
  baseURL: import.meta.env.VITE_API_URL ?? "http://localhost:8000",
  // The session JWT lives in an httpOnly cookie.
  withCredentials: true,
})
