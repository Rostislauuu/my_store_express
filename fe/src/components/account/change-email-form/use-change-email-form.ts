import { yupResolver } from "@hookform/resolvers/yup";
import { useMutation } from "@tanstack/react-query";
import { useForm, useFormContext } from "react-hook-form";

import { applyServerErrors } from "@/api/apply-server-errors";
import { changeEmail } from "@/api/auth";
import {
  CHANGE_EMAIL_FORM_DEFAULT_VALUES,
  changeEmailFormSchema,
  type TChangeEmailForm,
} from "./change-email-form.schema";
import type { TChangeEmailFormProps } from "./change-email-form.types";

const FORM_FIELDS = Object.keys(CHANGE_EMAIL_FORM_DEFAULT_VALUES);

export const useChangeEmailForm = ({ onSuccess }: TChangeEmailFormProps) => {
  const methods = useForm<TChangeEmailForm>({
    resolver: yupResolver(changeEmailFormSchema),
    defaultValues: CHANGE_EMAIL_FORM_DEFAULT_VALUES,
  });

  // The email only changes once the link is opened, so nothing to refetch yet.
  const changeEmailMutation = useMutation({ mutationFn: changeEmail });

  const submitForm = async (values: TChangeEmailForm) => {
    try {
      await changeEmailMutation.mutateAsync(values);
      // Passwords never stay in the form after a submit.
      methods.reset(CHANGE_EMAIL_FORM_DEFAULT_VALUES);
      onSuccess(values.newEmail);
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
export const useChangeEmailFormContext = () => useFormContext<TChangeEmailForm>();
