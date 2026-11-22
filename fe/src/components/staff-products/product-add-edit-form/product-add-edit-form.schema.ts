import * as yup from "yup";

import { parsePriceToCents, PRICE_PATTERN } from "@/shared/money";

// Mirrors the API's rules (ITEMS_DFA 4.3), so most mistakes show before anything uploads.
// The server still checks everything, and its errors land on the same fields.

export const PRODUCT_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const MAX_PRODUCT_IMAGES = 5;
export const MAX_PRODUCT_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_NAME_LENGTH = 120;
const MAX_DESCRIPTION_LENGTH = 2000;
const MIN_PRICE_CENTS = 1;
const MAX_PRICE_CENTS = 10_000_000;
const MAX_STOCK = 100_000;

const MARKUP = /[<>]/;
const noMarkup = (value: string | undefined) => !MARKUP.test(value ?? "");

export const productAddEditFormSchema = yup.object({
  name: yup
    .string()
    .trim()
    .required("Enter a name")
    .max(MAX_NAME_LENGTH, `Use ${MAX_NAME_LENGTH} characters or fewer`)
    .test("no-markup", "Remove the < and > characters", noMarkup),
  description: yup
    .string()
    .trim()
    .defined()
    .max(MAX_DESCRIPTION_LENGTH, `Use ${MAX_DESCRIPTION_LENGTH} characters or fewer`)
    .test("no-markup", "Remove the < and > characters", noMarkup),
  // Dollars as typed ("19.99"), turned into cents in toRequestBody.
  price: yup
    .string()
    .trim()
    .required("Enter a price")
    .matches(PRICE_PATTERN, "Enter a price like 19.99")
    .test("range", "Enter a price from $0.01 to $100,000.00", (value) => {
      const cents = parsePriceToCents(value ?? "");
      return cents !== null && cents >= MIN_PRICE_CENTS && cents <= MAX_PRICE_CENTS;
    }),
  stock: yup
    .string()
    .trim()
    .required("Enter how many you have")
    .matches(/^\d+$/, "Enter a whole number")
    .test("range", `Enter a stock count from 0 to ${MAX_STOCK.toLocaleString("en-US")}`, (value) => Number(value) <= MAX_STOCK),
  // In order: the first is the cover.
  images: yup
    .array(yup.mixed<File>().required())
    .defined()
    .max(MAX_PRODUCT_IMAGES, `Add up to ${MAX_PRODUCT_IMAGES} pictures`)
    .test("type", "Use JPEG, PNG or WebP pictures", (files) =>
      (files ?? []).every((file) => PRODUCT_IMAGE_TYPES.includes(file.type)),
    )
    .test("size", "Each picture must be 5 MB or smaller", (files) =>
      (files ?? []).every((file) => file.size <= MAX_PRODUCT_IMAGE_BYTES),
    ),
});

export type TProductAddEditForm = yup.InferType<typeof productAddEditFormSchema>;

export const PRODUCT_ADD_EDIT_FORM_DEFAULT_VALUES: TProductAddEditForm = {
  name: "",
  description: "",
  price: "",
  stock: "",
  images: [],
};
