import type { ComponentType } from "react";

import { ProductDetails } from "./components/product-details";
import { ProductPictures } from "./components/product-pictures";
import { ProductPricing } from "./components/product-pricing";
import type { TProductSectionProps } from "./product-add-edit-form.types";

type TProductFormSection = {
  title: string;
  value: string;
  Component: ComponentType<TProductSectionProps>;
  // Height of the loading skeleton once editing loads an item (next DFA).
  skeletonClassName: string;
};

export const PRODUCT_FORM_SECTIONS: TProductFormSection[] = [
  { title: "Details", value: "details", Component: ProductDetails, skeletonClassName: "h-40" },
  { title: "Price and stock", value: "pricing", Component: ProductPricing, skeletonClassName: "h-20" },
  { title: "Pictures", value: "pictures", Component: ProductPictures, skeletonClassName: "h-32" },
];
