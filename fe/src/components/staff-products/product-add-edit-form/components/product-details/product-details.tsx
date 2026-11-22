import { Controller } from "react-hook-form";

import { FormInput } from "@/components/form-input";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";

import type { TProductSectionProps } from "../../product-add-edit-form.types";
import { useProductAddEditFormContext } from "../../use-product-add-edit-form";

export const ProductDetails = ({ isDisabled = false }: TProductSectionProps) => {
  const { control } = useProductAddEditFormContext();

  return (
    <FieldGroup>
      <FormInput
        control={control}
        name="name"
        label="Name"
        placeholder="Desk lamp"
        autoComplete="off"
        disabled={isDisabled}
        description="Customers see this. No two items can share a name."
        data-testid="product-name-input"
      />
      <Controller
        control={control}
        name="description"
        render={({ field, fieldState }) => (
          <Field data-invalid={fieldState.invalid}>
            <FieldLabel htmlFor="description">Description</FieldLabel>
            <Textarea
              {...field}
              id="description"
              rows={3}
              placeholder="Warm light, brass base, fits a small desk."
              disabled={isDisabled}
              aria-invalid={fieldState.invalid}
              aria-describedby={fieldState.invalid ? "description-error" : "description-hint"}
              className="max-h-48"
              data-testid="product-description-input"
            />
            {fieldState.invalid ? (
              <FieldError id="description-error" errors={[fieldState.error]} />
            ) : (
              <FieldDescription id="description-hint">Optional. Plain text, line breaks allowed.</FieldDescription>
            )}
          </Field>
        )}
      />
    </FieldGroup>
  );
};
