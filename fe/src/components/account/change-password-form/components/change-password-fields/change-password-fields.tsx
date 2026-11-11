import { FormInput } from "@/components/form-input";
import { FieldGroup } from "@/components/ui/field";
import { PASSWORD_HINT } from "@/shared/auth/auth.validation";
import { useChangePasswordFormContext } from "../../use-change-password-form";

export const ChangePasswordFields = () => {
  const { control } = useChangePasswordFormContext();

  return (
    <FieldGroup>
      <FormInput
        control={control}
        name="currentPassword"
        label="Current password"
        type="password"
        autoComplete="current-password"
        data-testid="change-password-currentPassword-input"
      />
      <FormInput
        control={control}
        name="newPassword"
        label="New password"
        type="password"
        autoComplete="new-password"
        description={PASSWORD_HINT}
        data-testid="change-password-newPassword-input"
      />
      <FormInput
        control={control}
        name="confirmPassword"
        label="Repeat new password"
        type="password"
        autoComplete="new-password"
        data-testid="change-password-confirmPassword-input"
      />
    </FieldGroup>
  );
};
