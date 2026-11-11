import { FormInput } from "@/components/form-input";
import { FieldGroup } from "@/components/ui/field";
import { useDeleteAccountFormContext } from "../../use-delete-account-form";

export const DeleteAccountFields = () => {
  const { control } = useDeleteAccountFormContext();

  return (
    <FieldGroup>
      <FormInput
        control={control}
        name="password"
        label="Password"
        type="password"
        autoComplete="current-password"
        data-testid="delete-account-password-input"
      />
    </FieldGroup>
  );
};
