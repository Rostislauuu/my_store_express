import { FormInput } from "@/components/form-input";
import { FieldGroup } from "@/components/ui/field";
import { PASSWORD_HINT } from "@/shared/auth/auth.validation";
import { useRegisterFormContext } from "../../use-register-form";

export const RegisterFields = () => {
  const { control } = useRegisterFormContext();

  return (
    <FieldGroup>
      <FormInput
        control={control}
        name="name"
        label="Name"
        type="text"
        autoComplete="name"
        data-testid="register-name-input"
      />
      <FormInput
        control={control}
        name="email"
        label="Email"
        type="email"
        autoComplete="email"
        inputMode="email"
        placeholder="you@example.com"
        data-testid="register-email-input"
      />
      <FormInput
        control={control}
        name="password"
        label="Password"
        type="password"
        autoComplete="new-password"
        description={PASSWORD_HINT}
        data-testid="register-password-input"
      />
    </FieldGroup>
  );
};
