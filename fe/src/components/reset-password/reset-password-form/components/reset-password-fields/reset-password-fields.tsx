import { FormInput } from "@/components/form-input";
import { FieldGroup } from "@/components/ui/field";
import { PASSWORD_HINT } from "@/shared/auth/auth.validation";
import { useResetPasswordFormContext } from "../../use-reset-password-form";

export const ResetPasswordFields = () => {
  const { control } = useResetPasswordFormContext();

  return (
    <FieldGroup>
      <FormInput
        control={control}
        name="newPassword"
        label="New password"
        type="password"
        autoComplete="new-password"
        description={PASSWORD_HINT}
        data-testid="reset-password-newPassword-input"
      />
      <FormInput
        control={control}
        name="confirmPassword"
        label="Repeat new password"
        type="password"
        autoComplete="new-password"
        data-testid="reset-password-confirmPassword-input"
      />
    </FieldGroup>
  );
};
