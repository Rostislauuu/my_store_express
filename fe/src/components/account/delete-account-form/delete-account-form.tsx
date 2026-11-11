import { FormProvider } from "react-hook-form";

import { FormRootError } from "@/components/form-root-error";
import { Button } from "@/components/ui/button";
import { DeleteAccountFields } from "./components/delete-account-fields";
import type { TDeleteAccountFormProps } from "./delete-account-form.types";
import { useDeleteAccountForm } from "./use-delete-account-form";

export const DeleteAccountForm = ({ onSuccess, onCancel }: TDeleteAccountFormProps) => {
  const { methods, onSubmit } = useDeleteAccountForm({ onSuccess });
  const { isSubmitting, errors } = methods.formState;

  return (
    <FormProvider {...methods}>
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-6">
        <DeleteAccountFields />

        <FormRootError message={errors.root?.server?.message} />

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={onCancel}>
            Keep my account
          </Button>
          <Button type="submit" variant="destructive" disabled={isSubmitting}>
            Delete my account
          </Button>
        </div>
      </form>
    </FormProvider>
  );
};
