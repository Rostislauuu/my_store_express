import { FormProvider } from "react-hook-form";

import { FormRootError } from "@/components/form-root-error";
import { Button } from "@/components/ui/button";
import { ChangeEmailFields } from "./components/change-email-fields";
import type { TChangeEmailFormProps } from "./change-email-form.types";
import { useChangeEmailForm } from "./use-change-email-form";

export const ChangeEmailForm = ({ onSuccess }: TChangeEmailFormProps) => {
  const { methods, onSubmit } = useChangeEmailForm({ onSuccess });
  const { isSubmitting, errors } = methods.formState;

  return (
    <FormProvider {...methods}>
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-6">
        <ChangeEmailFields />

        <FormRootError message={errors.root?.server?.message} />

        <Button type="submit" className="self-start" disabled={isSubmitting}>
          Send confirmation link
        </Button>
      </form>
    </FormProvider>
  );
};
