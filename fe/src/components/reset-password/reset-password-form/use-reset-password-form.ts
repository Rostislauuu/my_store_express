import { yupResolver } from "@hookform/resolvers/yup";
import { useMutation } from "@tanstack/react-query";
import { useForm, useFormContext } from "react-hook-form";

import { applyServerErrors } from "@/api/apply-server-errors";
import { clearSession, resetPassword } from "@/api/auth";
import {
  RESET_PASSWORD_FORM_DEFAULT_VALUES,
  resetPasswordFormSchema,
  type TResetPasswordForm,
} from "./reset-password-form.schema";
import type { TResetPasswordFormProps } from "./reset-password-form.types";

const FORM_FIELDS = Object.keys(RESET_PASSWORD_FORM_DEFAULT_VALUES);

export const useResetPasswordForm = ({ token, onSuccess }: TResetPasswordFormProps) => {
  const methods = useForm<TResetPasswordForm>({
    resolver: yupResolver(resetPasswordFormSchema),
    defaultValues: RESET_PASSWORD_FORM_DEFAULT_VALUES,
  });

  // A reset ends every session, this tab's included (the API clears its cookies).
  const resetMutation = useMutation({ mutationFn: resetPassword, onSuccess: clearSession });

  const submitForm = async ({ newPassword }: TResetPasswordForm) => {
    try {
      await resetMutation.mutateAsync({ token, newPassword });
      // Passwords never stay in the form after a submit.
      methods.reset(RESET_PASSWORD_FORM_DEFAULT_VALUES);
      onSuccess();
    } catch (error) {
      // A bad or used link arrives as TOKEN_INVALID, which has no field here: it shows above the button.
      applyServerErrors(error, methods.setError, FORM_FIELDS);
    }
  };

  return {
    methods,
    onSubmit: methods.handleSubmit(submitForm),
  };
};

// Context accessor used by section components, to avoid prop drilling
export const useResetPasswordFormContext = () => useFormContext<TResetPasswordForm>();
