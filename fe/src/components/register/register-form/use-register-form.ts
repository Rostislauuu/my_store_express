import { yupResolver } from "@hookform/resolvers/yup";
import { useMutation } from "@tanstack/react-query";
import { useForm, useFormContext } from "react-hook-form";

import { applyServerErrors } from "@/api/apply-server-errors";
import { register, setSignedInUser } from "@/api/auth";
import {
  REGISTER_FORM_DEFAULT_VALUES,
  registerFormSchema,
  type TRegisterForm,
} from "./register-form.schema";
import type { TRegisterFormProps } from "./register-form.types";

const FORM_FIELDS = Object.keys(REGISTER_FORM_DEFAULT_VALUES);

export const useRegisterForm = ({ onSuccess }: TRegisterFormProps) => {
  const methods = useForm<TRegisterForm>({
    resolver: yupResolver(registerFormSchema),
    defaultValues: REGISTER_FORM_DEFAULT_VALUES,
  });

  // Registering also signs in: the API sets the session cookies.
  const registerMutation = useMutation({ mutationFn: register, onSuccess: setSignedInUser });

  const submitForm = async (values: TRegisterForm) => {
    try {
      const user = await registerMutation.mutateAsync(values);
      // Passwords never stay in the form after a submit.
      methods.reset(REGISTER_FORM_DEFAULT_VALUES);
      onSuccess(user);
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
export const useRegisterFormContext = () => useFormContext<TRegisterForm>();
