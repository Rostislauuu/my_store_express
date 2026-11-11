import { FormProvider } from "react-hook-form";

import { FormRootError } from "@/components/form-root-error";
import { Button } from "@/components/ui/button";
import { ForgotPasswordFields } from "./components/forgot-password-fields";
import type { TForgotPasswordFormProps } from "./forgot-password-form.types";
import { useForgotPasswordForm } from "./use-forgot-password-form";

export const ForgotPasswordForm = ({ onSuccess }: TForgotPasswordFormProps) => {
  const { methods, onSubmit } = useForgotPasswordForm({ onSuccess });
  const { isSubmitting, errors } = methods.formState;

  return (
    <FormProvider {...methods}>
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-6">
        <ForgotPasswordFields />

        <FormRootError message={errors.root?.server?.message} />

        <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
          Send reset link
        </Button>
      </form>
    </FormProvider>
  );
};
