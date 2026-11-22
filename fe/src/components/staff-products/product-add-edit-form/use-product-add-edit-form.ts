import { useState } from "react";
import { yupResolver } from "@hookform/resolvers/yup";
import { useForm, useFormContext } from "react-hook-form";

import { applyServerErrors } from "@/api/apply-server-errors";
import { useCreateProduct, type TCreateProductData } from "@/api/products";
import { parsePriceToCents } from "@/shared/money";

import {
  PRODUCT_ADD_EDIT_FORM_DEFAULT_VALUES,
  productAddEditFormSchema,
  type TProductAddEditForm,
} from "./product-add-edit-form.schema";
import type { TProductAddEditFormProps } from "./product-add-edit-form.types";

const FORM_FIELDS = Object.keys(PRODUCT_ADD_EDIT_FORM_DEFAULT_VALUES);
// The API names the money and the stock by their unit; the form by what the user types.
const SERVER_FIELD_MAP = { priceCents: "price", onHand: "stock" };

const toRequestBody = (values: TProductAddEditForm): { data: TCreateProductData; images: File[] } => ({
  data: {
    name: values.name,
    description: values.description || undefined,
    // The schema has already checked the format and range.
    priceCents: parsePriceToCents(values.price) ?? 0,
    onHand: Number(values.stock),
  },
  images: values.images,
});

export const useProductAddEditForm = ({ onSuccess }: Pick<TProductAddEditFormProps, "onSuccess">) => {
  const createProductMutation = useCreateProduct();
  // Percent of the upload sent, while the request is in flight; null otherwise.
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);

  const methods = useForm<TProductAddEditForm>({
    resolver: yupResolver(productAddEditFormSchema),
    defaultValues: PRODUCT_ADD_EDIT_FORM_DEFAULT_VALUES,
  });

  const submitForm = async (values: TProductAddEditForm) => {
    setUploadProgress(0);
    try {
      const product = await createProductMutation.mutateAsync({
        ...toRequestBody(values),
        onUploadProgress: ({ loaded, total }) => setUploadProgress(total ? Math.round((loaded / total) * 100) : null),
      });
      methods.reset(PRODUCT_ADD_EDIT_FORM_DEFAULT_VALUES);
      onSuccess(product);
    } catch (error) {
      applyServerErrors(error, methods.setError, FORM_FIELDS, SERVER_FIELD_MAP);
    } finally {
      setUploadProgress(null);
    }
  };

  return {
    methods,
    onSubmit: methods.handleSubmit(submitForm),
    uploadProgress,
  };
};

// Context accessor used by section components, to avoid prop drilling
export const useProductAddEditFormContext = () => useFormContext<TProductAddEditForm>();
