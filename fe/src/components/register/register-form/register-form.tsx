import { FormProvider } from "react-hook-form";

import { FormRootError } from "@/components/form-root-error";
import { Button } from "@/components/ui/button";
import { RegisterFields } from "./components/register-fields";
import type { TRegisterFormProps } from "./register-form.types";
import { useRegisterForm } from "./use-register-form";

export const RegisterForm = ({ onSuccess }: TRegisterFormProps) => {
  const { methods, onSubmit } = useRegisterForm({ onSuccess });
  const { isSubmitting, errors } = methods.formState;

  return (
    <FormProvider {...methods}>
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-6">
        <RegisterFields />

        <FormRootError message={errors.root?.server?.message} />

        <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
          Create account
        </Button>
      </form>
    </FormProvider>
  );
};
