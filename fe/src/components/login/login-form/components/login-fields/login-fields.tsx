import { Link } from "react-router";

import { FormInput } from "@/components/form-input";
import { FieldGroup } from "@/components/ui/field";
import { useLoginFormContext } from "../../use-login-form";

export const LoginFields = () => {
  const { control } = useLoginFormContext();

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
        data-testid="login-email-input"
      />
      <FormInput
        control={control}
        name="password"
        label="Password"
        type="password"
        autoComplete="current-password"
        data-testid="login-password-input"
      />
      <Link
        to="/forgot-password"
        className="-mt-2 self-end text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
      >
        Forgot your password?
      </Link>
    </FieldGroup>
  );
};
