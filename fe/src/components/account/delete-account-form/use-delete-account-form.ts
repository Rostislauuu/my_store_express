import { yupResolver } from "@hookform/resolvers/yup";
import { useForm, useFormContext } from "react-hook-form";

import {
  DELETE_ACCOUNT_FORM_DEFAULT_VALUES,
  deleteAccountFormSchema,
  type TDeleteAccountForm,
} from "./delete-account-form.schema";
import type { TDeleteAccountFormProps } from "./delete-account-form.types";

export const useDeleteAccountForm = ({ onSuccess }: Pick<TDeleteAccountFormProps, "onSuccess">) => {
  const methods = useForm<TDeleteAccountForm>({
    resolver: yupResolver(deleteAccountFormSchema),
    defaultValues: DELETE_ACCOUNT_FORM_DEFAULT_VALUES,
  });

  const submitForm = (values: TDeleteAccountForm) => {
    // UI only for now. The API step replaces this with DELETE /auth/account
    // and maps failures through applyServerErrors.
    // Passwords never stay in the form after a submit.
    methods.reset(DELETE_ACCOUNT_FORM_DEFAULT_VALUES);
    onSuccess(values);
  };

  return {
    methods,
    onSubmit: methods.handleSubmit(submitForm),
  };
};

// Context accessor used by section components, to avoid prop drilling
export const useDeleteAccountFormContext = () => useFormContext<TDeleteAccountForm>();
