import { keepPreviousData, queryOptions, useMutation, useQuery } from "@tanstack/react-query";
import { isAxiosError, type AxiosProgressEvent } from "axios";

import { apiClient } from "./client";
import { queryClient } from "./query-client";
import type { TSorting } from "./sorting";

// Shapes from .docs/ITEMS_DFA.md section 7. Prices are integer cents, picture URLs absolute.

const PUBLIC_PATH = "/api/v1/products";
const STAFF_PATH = "/api/v1/staff/products";

export const PRODUCT_STATUSES = ["active", "discontinued"] as const;
export type TProductStatus = (typeof PRODUCT_STATUSES)[number];
/** "all" is a filter value, not a status. */
export type TProductStatusFilter = TProductStatus | "all";

/** What the product lists can be sorted by (sortingParameter). */
export const PRODUCT_SORTING_PARAMETERS = ["createdAt", "price"] as const;
export type TProductSortingParameter = (typeof PRODUCT_SORTING_PARAMETERS)[number];
export type TProductSorting = TSorting<TProductSortingParameter>;

export type TApiProductImage = {
  /** WebP, at most 1600 px on the long side. */
  url: string;
  /** WebP, at most 400 px on the long side. */
  thumbUrl: string;
  width: number;
  height: number;
};

export type TApiProduct = {
  id: number;
  name: string;
  priceCents: number;
  status: TProductStatus;
  /** A top item, shown with TopBadge. */
  isTop: boolean;
  /** on_hand minus units held in checkouts. */
  available: number;
  /** The cover picture. */
  image: TApiProductImage | null;
  createdAt: string;
};

export type TApiStaffProduct = TApiProduct & {
  description: string;
  onHand: number;
  reserved: number;
  imageCount: number;
  updatedAt: string;
};

export type TApiCreatedProduct = TApiStaffProduct & { images: (TApiProductImage & { id: number })[] };

/** GET /products/:id: the product page (FE-5). */
export type TApiProductDetail = TApiProduct & {
  /** Plain text that may hold line breaks; "" when there's none. */
  description: string;
  /** Every picture in order. The first is the cover, also in image. */
  images: TApiProductImage[];
};

/** GET /products/:id/availability: stock and price right now, never cached (CART_DFA 7). */
export type TApiAvailability = Pick<TApiProduct, "status" | "priceCents" | "available"> & { productId: number };

export type TApiProductPage<T> = { items: T[]; page: number; pageSize: number; total: number };

/** What the lists send. createdFrom is inclusive and createdTo exclusive, both UTC instants. */
export type TProductQuery = TProductSorting & {
  status: TProductStatusFilter;
  createdFrom?: string;
  createdTo?: string;
  page: number;
  pageSize: number;
};

export type TCreateProductData = {
  name: string;
  description?: string;
  priceCents: number;
  onHand: number;
};

export const productKeys = {
  all: ["products"] as const,
  list: (query: TProductQuery) => ["products", "list", query] as const,
  staff: (query: TProductQuery) => ["products", "staff", query] as const,
  detail: (id: number) => ["products", "detail", id] as const,
  availability: (id: number) => ["products", "availability", id] as const,
};

export const fetchProducts = (query: TProductQuery) =>
  apiClient.get<TApiProductPage<TApiProduct>>(PUBLIC_PATH, { params: query }).then(({ data }) => data);

export const fetchStaffProducts = (query: TProductQuery) =>
  apiClient.get<TApiProductPage<TApiStaffProduct>>(STAFF_PATH, { params: query }).then(({ data }) => data);

/**
 * The one multipart call: the details as a JSON "data" part, then each picture as an
 * "images" part, in order (the first is the cover). Axios sets the boundary itself.
 */
export const createProduct = (
  data: TCreateProductData,
  images: File[],
  onUploadProgress?: (event: AxiosProgressEvent) => void,
) => {
  const body = new FormData();
  body.append("data", JSON.stringify(data));
  for (const image of images) body.append("images", image);
  return apiClient
    .post<{ product: TApiCreatedProduct }>(STAFF_PATH, body, { onUploadProgress })
    .then(({ data: response }) => response.product);
};

// Descriptive data can lag a little (guide 7.6). The server re-checks stock on add to cart.
export const productsQueryOptions = (query: TProductQuery) =>
  queryOptions({
    queryKey: productKeys.list(query),
    queryFn: () => fetchProducts(query),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });

export const useProducts = (query: TProductQuery) => useQuery(productsQueryOptions(query));

// Staff manage stock from this table, so it's never served from the query cache.
export const useStaffProducts = (query: TProductQuery) =>
  useQuery({
    queryKey: productKeys.staff(query),
    queryFn: () => fetchStaffProducts(query),
    staleTime: 0,
    placeholderData: keepPreviousData,
  });

export const fetchProduct = (id: number) =>
  apiClient.get<{ product: TApiProductDetail }>(`${PUBLIC_PATH}/${id}`).then(({ data }) => data.product);

export const fetchAvailability = (id: number) =>
  apiClient.get<TApiAvailability>(`${PUBLIC_PATH}/${id}/availability`).then(({ data }) => data);

/** A 404 from the API: no such product, or a malformed id. */
export const isNotFoundError = (error: unknown) => isAxiosError(error) && error.response?.status === 404;

// A 404 won't change on a retry, so it shows at once instead of after three.
const retryUnlessNotFound = (failureCount: number, error: unknown) => !isNotFoundError(error) && failureCount < 3;

/** The product page's description and pictures. They can lag a little, like the list (guide 7.6). */
export const useProduct = (id: number | null) =>
  useQuery({
    queryKey: productKeys.detail(id ?? 0),
    queryFn: () => fetchProduct(id ?? 0),
    enabled: id !== null,
    staleTime: 60_000,
    retry: retryUnlessNotFound,
  });

/** Stock and price for the product page: never served from the query cache (CART_DFA 4.5). */
export const useAvailability = (id: number | null) =>
  useQuery({
    queryKey: productKeys.availability(id ?? 0),
    queryFn: () => fetchAvailability(id ?? 0),
    enabled: id !== null,
    staleTime: 0,
    retry: retryUnlessNotFound,
  });

/** Every product query: both lists, product pages and availability. */
export const refreshProducts = () => queryClient.invalidateQueries({ queryKey: productKeys.all });

type TCreateProductVariables = {
  data: TCreateProductData;
  images: File[];
  onUploadProgress?: (event: AxiosProgressEvent) => void;
};

/** Refreshes both lists afterwards: the Items table and the Products page. */
export const useCreateProduct = () =>
  useMutation({
    mutationFn: ({ data, images, onUploadProgress }: TCreateProductVariables) =>
      createProduct(data, images, onUploadProgress),
    onSuccess: refreshProducts,
  });
