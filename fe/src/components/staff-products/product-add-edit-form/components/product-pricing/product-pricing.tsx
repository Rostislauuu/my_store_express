import { FormInput } from "@/components/form-input";
import { FieldGroup } from "@/components/ui/field";

import type { TProductSectionProps } from "../../product-add-edit-form.types";
import { useProductAddEditFormContext } from "../../use-product-add-edit-form";

export const ProductPricing = ({ isDisabled = false }: TProductSectionProps) => {
  const { control } = useProductAddEditFormContext();

  return (
    <FieldGroup className="grid gap-4 sm:grid-cols-2">
      <FormInput
        control={control}
        name="price"
        label="Price (USD)"
        placeholder="19.99"
        inputMode="decimal"
        autoComplete="off"
        disabled={isDisabled}
        data-testid="product-price-input"
      />
      <FormInput
        control={control}
        name="stock"
        label="Stock"
        placeholder="0"
        inputMode="numeric"
        autoComplete="off"
        disabled={isDisabled}
        description="How many you have to sell."
        data-testid="product-stock-input"
      />
    </FieldGroup>
  );
};
