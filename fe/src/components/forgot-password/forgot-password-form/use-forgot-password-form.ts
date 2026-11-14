import { yupResolver } from "@hookform/resolvers/yup";
import { useMutation } from "@tanstack/react-query";
import { useForm, useFormContext } from "react-hook-form";

import { applyServerErrors } from "@/api/apply-server-errors";
import { forgotPassword } from "@/api/auth";
import {
  FORGOT_PASSWORD_FORM_DEFAULT_VALUES,
  forgotPasswordFormSchema,
  type TForgotPasswordForm,
} from "./forgot-password-form.schema";
import type { TForgotPasswordFormProps } from "./forgot-password-form.types";

const FORM_FIELDS = Object.keys(FORGOT_PASSWORD_FORM_DEFAULT_VALUES);

export const useForgotPasswordForm = ({ onSuccess }: TForgotPasswordFormProps) => {
  const methods = useForm<TForgotPasswordForm>({
    resolver: yupResolver(forgotPasswordFormSchema),
    defaultValues: FORGOT_PASSWORD_FORM_DEFAULT_VALUES,
  });

  const forgotMutation = useMutation({ mutationFn: forgotPassword });

  const submitForm = async (values: TForgotPasswordForm) => {
    try {
      // 202 whether or not the account exists.
      await forgotMutation.mutateAsync(values.email);
      methods.reset(values);
      onSuccess(values);
    } catch (error) {
      applyServerErrors(error, methods.setError, FORM_FIELDS);
    }
  };

  return {
    methods,
    onSubmit: methods.handleSubmit(submitForm),
  };
};

// Context accessor used by section components, to avoid prop drilling
export const useForgotPasswordFormContext = () => useFormContext<TForgotPasswordForm>();
