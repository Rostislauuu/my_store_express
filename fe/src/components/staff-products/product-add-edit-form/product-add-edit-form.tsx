import { useEffect } from "react";
import { FormProvider } from "react-hook-form";

import { FormRootError } from "@/components/form-root-error";
import { Button } from "@/components/ui/button";
import { FieldLegend, FieldSet } from "@/components/ui/field";

import { PRODUCT_FORM_SECTIONS } from "./product-add-edit-form.configs";
import type { TProductAddEditFormProps } from "./product-add-edit-form.types";
import { useProductAddEditForm } from "./use-product-add-edit-form";

// Create an item (ITEMS_DFA 3.2). The item and its pictures are saved in one request,
// all or nothing; the button shows the upload's progress, then "Saving…" while the
// server processes the pictures.
export const ProductAddEditForm = ({ onSuccess, onCancel, onStatusChange }: TProductAddEditFormProps) => {
  const { methods, onSubmit, uploadProgress } = useProductAddEditForm({ onSuccess });
  const { isDirty, isSubmitting, errors } = methods.formState;

  useEffect(() => {
    onStatusChange?.({ isDirty, isSubmitting });
  }, [isDirty, isSubmitting, onStatusChange]);

  const submitLabel = !isSubmitting
    ? "Create item"
    : uploadProgress !== null && uploadProgress < 100
      ? `Uploading ${uploadProgress}%`
      : "Saving…";

  return (
    <FormProvider {...methods}>
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-6" aria-busy={isSubmitting}>
        {PRODUCT_FORM_SECTIONS.map(({ title, value, Component }) => (
          <FieldSet key={value} id={`product-form-${value}`}>
            <FieldLegend>{title}</FieldLegend>
            <Component isDisabled={isSubmitting} />
          </FieldSet>
        ))}

        <FormRootError message={errors.root?.server?.message} />

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={onCancel} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" disabled={isSubmitting} data-testid="product-form-submit">
            {submitLabel}
          </Button>
        </div>
      </form>
    </FormProvider>
  );
};
