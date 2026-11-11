import { yupResolver } from "@hookform/resolvers/yup";
import { useForm, useFormContext } from "react-hook-form";

import {
  LOGIN_FORM_DEFAULT_VALUES,
  loginFormSchema,
  type TLoginForm,
} from "./login-form.schema";
import type { TLoginFormProps } from "./login-form.types";

export const useLoginForm = ({ onSuccess }: TLoginFormProps) => {
  const methods = useForm<TLoginForm>({
    resolver: yupResolver(loginFormSchema),
    defaultValues: LOGIN_FORM_DEFAULT_VALUES,
  });

  const submitForm = (values: TLoginForm) => {
    // UI only for now. The API step replaces this with POST /auth/login
    // and maps failures through applyServerErrors.
    // Passwords never stay in the form after a submit.
    methods.reset(LOGIN_FORM_DEFAULT_VALUES);
    onSuccess(values);
  };

  return {
    methods,
    onSubmit: methods.handleSubmit(submitForm),
  };
};

// Context accessor used by section components, to avoid prop drilling
export const useLoginFormContext = () => useFormContext<TLoginForm>();
