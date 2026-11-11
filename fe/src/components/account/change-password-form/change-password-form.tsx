import { FormProvider } from "react-hook-form";

import { FormRootError } from "@/components/form-root-error";
import { Button } from "@/components/ui/button";
import { ChangePasswordFields } from "./components/change-password-fields";
import type { TChangePasswordFormProps } from "./change-password-form.types";
import { useChangePasswordForm } from "./use-change-password-form";

export const ChangePasswordForm = ({ onSuccess }: TChangePasswordFormProps) => {
  const { methods, onSubmit } = useChangePasswordForm({ onSuccess });
  const { isSubmitting, errors } = methods.formState;

  return (
    <FormProvider {...methods}>
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-6">
        <ChangePasswordFields />

        <FormRootError message={errors.root?.server?.message} />

        <Button type="submit" className="self-start" disabled={isSubmitting}>
          Change password
        </Button>
      </form>
    </FormProvider>
  );
};
