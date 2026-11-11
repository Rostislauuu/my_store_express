import { FormInput } from "@/components/form-input";
import { FieldGroup } from "@/components/ui/field";
import { useChangeEmailFormContext } from "../../use-change-email-form";

export const ChangeEmailFields = () => {
  const { control } = useChangeEmailFormContext();

  return (
    <FieldGroup>
      <FormInput
        control={control}
        name="newEmail"
        label="New email"
        type="email"
        autoComplete="email"
        inputMode="email"
        placeholder="you@example.com"
        data-testid="change-email-newEmail-input"
      />
      <FormInput
        control={control}
        name="password"
        label="Current password"
        type="password"
        autoComplete="current-password"
        data-testid="change-email-password-input"
      />
    </FieldGroup>
  );
};
