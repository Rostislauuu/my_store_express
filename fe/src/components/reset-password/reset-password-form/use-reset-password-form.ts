import { yupResolver } from "@hookform/resolvers/yup";
import { useForm, useFormContext } from "react-hook-form";

import {
  RESET_PASSWORD_FORM_DEFAULT_VALUES,
  resetPasswordFormSchema,
  type TResetPasswordForm,
} from "./reset-password-form.schema";
import type { TResetPasswordFormProps } from "./reset-password-form.types";

export const useResetPasswordForm = ({ onSuccess }: TResetPasswordFormProps) => {
  const methods = useForm<TResetPasswordForm>({
    resolver: yupResolver(resetPasswordFormSchema),
    defaultValues: RESET_PASSWORD_FORM_DEFAULT_VALUES,
  });

  const submitForm = (values: TResetPasswordForm) => {
    // UI only for now. The API step replaces this with POST /auth/password/reset
    // and maps failures through applyServerErrors.
    // Passwords never stay in the form after a submit.
    methods.reset(RESET_PASSWORD_FORM_DEFAULT_VALUES);
    onSuccess(values);
  };

  return {
    methods,
    onSubmit: methods.handleSubmit(submitForm),
  };
};

// Context accessor used by section components, to avoid prop drilling
export const useResetPasswordFormContext = () => useFormContext<TResetPasswordForm>();
