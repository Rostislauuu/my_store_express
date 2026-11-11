import { yupResolver } from "@hookform/resolvers/yup";
import { useForm, useFormContext } from "react-hook-form";

import {
  CHANGE_PASSWORD_FORM_DEFAULT_VALUES,
  changePasswordFormSchema,
  type TChangePasswordForm,
} from "./change-password-form.schema";
import type { TChangePasswordFormProps } from "./change-password-form.types";

export const useChangePasswordForm = ({ onSuccess }: TChangePasswordFormProps) => {
  const methods = useForm<TChangePasswordForm>({
    resolver: yupResolver(changePasswordFormSchema),
    defaultValues: CHANGE_PASSWORD_FORM_DEFAULT_VALUES,
  });

  const submitForm = (values: TChangePasswordForm) => {
    // UI only for now. The API step replaces this with PUT /auth/password
    // and maps failures through applyServerErrors.
    // Passwords never stay in the form after a submit.
    methods.reset(CHANGE_PASSWORD_FORM_DEFAULT_VALUES);
    onSuccess(values);
  };

  return {
    methods,
    onSubmit: methods.handleSubmit(submitForm),
  };
};

// Context accessor used by section components, to avoid prop drilling
export const useChangePasswordFormContext = () => useFormContext<TChangePasswordForm>();
