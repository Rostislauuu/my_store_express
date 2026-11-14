import { FormProvider } from "react-hook-form";

import { FormRootError } from "@/components/form-root-error";
import { Button } from "@/components/ui/button";
import { ResetPasswordFields } from "./components/reset-password-fields";
import type { TResetPasswordFormProps } from "./reset-password-form.types";
import { useResetPasswordForm } from "./use-reset-password-form";

export const ResetPasswordForm = ({ token, onSuccess }: TResetPasswordFormProps) => {
  const { methods, onSubmit } = useResetPasswordForm({ token, onSuccess });
  const { isSubmitting, errors } = methods.formState;

  return (
    <FormProvider {...methods}>
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-6">
        <ResetPasswordFields />

        <FormRootError message={errors.root?.server?.message} />

        <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
          Reset password
        </Button>
      </form>
    </FormProvider>
  );
};
