import type { TApiCreatedProduct } from "@/api/products";

export type TProductFormStatus = { isDirty: boolean; isSubmitting: boolean };

export type TProductAddEditFormProps = {
  onSuccess: (product: TApiCreatedProduct) => void;
  onCancel: () => void;
  /** Lets the dialog around the form ask before discarding changes, and stay open while saving. */
  onStatusChange?: (status: TProductFormStatus) => void;
};

export type TProductSectionProps = {
  isDisabled?: boolean;
};
