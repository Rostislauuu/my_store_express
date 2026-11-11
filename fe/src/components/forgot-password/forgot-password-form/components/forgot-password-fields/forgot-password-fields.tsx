import { FormInput } from "@/components/form-input";
import { FieldGroup } from "@/components/ui/field";
import { useForgotPasswordFormContext } from "../../use-forgot-password-form";

export const ForgotPasswordFields = () => {
  const { control } = useForgotPasswordFormContext();

  return (
    <FieldGroup>
      <FormInput
        control={control}
        name="email"
        label="Email"
        type="email"
        autoComplete="email"
        inputMode="email"
        placeholder="you@example.com"
        data-testid="forgot-password-email-input"
      />
    </FieldGroup>
  );
};
