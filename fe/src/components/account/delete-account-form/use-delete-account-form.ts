import { yupResolver } from "@hookform/resolvers/yup";
import { useMutation } from "@tanstack/react-query";
import { useForm, useFormContext } from "react-hook-form";

import { applyServerErrors } from "@/api/apply-server-errors";
import { deleteAccount } from "@/api/auth";
import {
  DELETE_ACCOUNT_FORM_DEFAULT_VALUES,
  deleteAccountFormSchema,
  type TDeleteAccountForm,
} from "./delete-account-form.schema";
import type { TDeleteAccountFormProps } from "./delete-account-form.types";

const FORM_FIELDS = Object.keys(DELETE_ACCOUNT_FORM_DEFAULT_VALUES);

export const useDeleteAccountForm = ({ onSuccess }: Pick<TDeleteAccountFormProps, "onSuccess">) => {
  const methods = useForm<TDeleteAccountForm>({
    resolver: yupResolver(deleteAccountFormSchema),
    defaultValues: DELETE_ACCOUNT_FORM_DEFAULT_VALUES,
  });

  // The caller leaves the private page before clearing the session (see DeleteAccountCard).
  const deleteMutation = useMutation({ mutationFn: deleteAccount });

  const submitForm = async ({ password }: TDeleteAccountForm) => {
    try {
      await deleteMutation.mutateAsync(password);
      // Passwords never stay in the form after a submit.
      methods.reset(DELETE_ACCOUNT_FORM_DEFAULT_VALUES);
      onSuccess();
    } catch (error) {
      methods.resetField("password");
      applyServerErrors(error, methods.setError, FORM_FIELDS);
    }
  };

  return {
    methods,
    onSubmit: methods.handleSubmit(submitForm),
  };
};

// Context accessor used by section components, to avoid prop drilling
export const useDeleteAccountFormContext = () => useFormContext<TDeleteAccountForm>();
