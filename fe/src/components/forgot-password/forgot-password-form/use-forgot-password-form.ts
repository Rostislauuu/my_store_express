import { yupResolver } from "@hookform/resolvers/yup";
import { useForm, useFormContext } from "react-hook-form";

import {
  FORGOT_PASSWORD_FORM_DEFAULT_VALUES,
  forgotPasswordFormSchema,
  type TForgotPasswordForm,
} from "./forgot-password-form.schema";
import type { TForgotPasswordFormProps } from "./forgot-password-form.types";

export const useForgotPasswordForm = ({ onSuccess }: TForgotPasswordFormProps) => {
  const methods = useForm<TForgotPasswordForm>({
    resolver: yupResolver(forgotPasswordFormSchema),
    defaultValues: FORGOT_PASSWORD_FORM_DEFAULT_VALUES,
  });

  const submitForm = (values: TForgotPasswordForm) => {
    // UI only for now. The API step replaces this with POST /auth/password/forgot
    // and maps failures through applyServerErrors.
    // Passwords never stay in the form after a submit.
    methods.reset(FORGOT_PASSWORD_FORM_DEFAULT_VALUES);
    onSuccess(values);
  };

  return {
    methods,
    onSubmit: methods.handleSubmit(submitForm),
  };
};

// Context accessor used by section components, to avoid prop drilling
export const useForgotPasswordFormContext = () => useFormContext<TForgotPasswordForm>();
