import { createBrowserRouter } from "react-router"

import { CatalogPage } from "@/features/catalog/catalog-page"

export const router = createBrowserRouter([
  { path: "/", element: <CatalogPage /> },
])
