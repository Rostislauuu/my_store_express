import { FormProvider } from "react-hook-form";

import { FormRootError } from "@/components/form-root-error";
import { Button } from "@/components/ui/button";
import { LoginFields } from "./components/login-fields";
import type { TLoginFormProps } from "./login-form.types";
import { useLoginForm } from "./use-login-form";

export const LoginForm = ({ onSuccess }: TLoginFormProps) => {
  const { methods, onSubmit } = useLoginForm({ onSuccess });
  const { isSubmitting, errors } = methods.formState;

  return (
    <FormProvider {...methods}>
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-6">
        <LoginFields />

        <FormRootError message={errors.root?.server?.message} />

        <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
          Log in
        </Button>
      </form>
    </FormProvider>
  );
};
