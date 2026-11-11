import { yupResolver } from "@hookform/resolvers/yup";
import { useForm, useFormContext } from "react-hook-form";

import {
  CHANGE_EMAIL_FORM_DEFAULT_VALUES,
  changeEmailFormSchema,
  type TChangeEmailForm,
} from "./change-email-form.schema";
import type { TChangeEmailFormProps } from "./change-email-form.types";

export const useChangeEmailForm = ({ onSuccess }: TChangeEmailFormProps) => {
  const methods = useForm<TChangeEmailForm>({
    resolver: yupResolver(changeEmailFormSchema),
    defaultValues: CHANGE_EMAIL_FORM_DEFAULT_VALUES,
  });

  const submitForm = (values: TChangeEmailForm) => {
    // UI only for now. The API step replaces this with POST /auth/email/change
    // and maps failures through applyServerErrors.
    // Passwords never stay in the form after a submit.
    methods.reset(CHANGE_EMAIL_FORM_DEFAULT_VALUES);
    onSuccess(values);
  };

  return {
    methods,
    onSubmit: methods.handleSubmit(submitForm),
  };
};

// Context accessor used by section components, to avoid prop drilling
export const useChangeEmailFormContext = () => useFormContext<TChangeEmailForm>();
