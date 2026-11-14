import { yupResolver } from "@hookform/resolvers/yup";
import { useMutation } from "@tanstack/react-query";
import { useForm, useFormContext } from "react-hook-form";

import { applyServerErrors } from "@/api/apply-server-errors";
import { changePassword, setSignedInUser } from "@/api/auth";
import {
  CHANGE_PASSWORD_FORM_DEFAULT_VALUES,
  changePasswordFormSchema,
  type TChangePasswordForm,
} from "./change-password-form.schema";
import type { TChangePasswordFormProps } from "./change-password-form.types";

const FORM_FIELDS = Object.keys(CHANGE_PASSWORD_FORM_DEFAULT_VALUES);

export const useChangePasswordForm = ({ onSuccess }: TChangePasswordFormProps) => {
  const methods = useForm<TChangePasswordForm>({
    resolver: yupResolver(changePasswordFormSchema),
    defaultValues: CHANGE_PASSWORD_FORM_DEFAULT_VALUES,
  });

  // The API signs out every other session and gives this one a fresh access cookie.
  const changePasswordMutation = useMutation({ mutationFn: changePassword, onSuccess: setSignedInUser });

  const submitForm = async ({ currentPassword, newPassword }: TChangePasswordForm) => {
    try {
      await changePasswordMutation.mutateAsync({ currentPassword, newPassword });
      // Passwords never stay in the form after a submit.
      methods.reset(CHANGE_PASSWORD_FORM_DEFAULT_VALUES);
      onSuccess();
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
export const useChangePasswordFormContext = () => useFormContext<TChangePasswordForm>();
