import { yupResolver } from "@hookform/resolvers/yup";
import { useMutation } from "@tanstack/react-query";
import { useForm, useFormContext } from "react-hook-form";

import { applyServerErrors } from "@/api/apply-server-errors";
import { login, setSignedInUser } from "@/api/auth";
import {
  LOGIN_FORM_DEFAULT_VALUES,
  loginFormSchema,
  type TLoginForm,
} from "./login-form.schema";
import type { TLoginFormProps } from "./login-form.types";

const FORM_FIELDS = Object.keys(LOGIN_FORM_DEFAULT_VALUES);

export const useLoginForm = ({ onSuccess }: TLoginFormProps) => {
  const methods = useForm<TLoginForm>({
    resolver: yupResolver(loginFormSchema),
    defaultValues: LOGIN_FORM_DEFAULT_VALUES,
  });

  const loginMutation = useMutation({ mutationFn: login, onSuccess: setSignedInUser });

  const submitForm = async (values: TLoginForm) => {
    try {
      const user = await loginMutation.mutateAsync(values);
      // Passwords never stay in the form after a submit.
      methods.reset(LOGIN_FORM_DEFAULT_VALUES);
      onSuccess(user);
    } catch (error) {
      // Keep the email, drop the password, then show why.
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
export const useLoginFormContext = () => useFormContext<TLoginForm>();
