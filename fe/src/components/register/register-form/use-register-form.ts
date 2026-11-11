import { yupResolver } from "@hookform/resolvers/yup";
import { useForm, useFormContext } from "react-hook-form";

import {
  REGISTER_FORM_DEFAULT_VALUES,
  registerFormSchema,
  type TRegisterForm,
} from "./register-form.schema";
import type { TRegisterFormProps } from "./register-form.types";

export const useRegisterForm = ({ onSuccess }: TRegisterFormProps) => {
  const methods = useForm<TRegisterForm>({
    resolver: yupResolver(registerFormSchema),
    defaultValues: REGISTER_FORM_DEFAULT_VALUES,
  });

  const submitForm = (values: TRegisterForm) => {
    // UI only for now. The API step replaces this with POST /auth/register
    // and maps failures through applyServerErrors.
    // Passwords never stay in the form after a submit.
    methods.reset(REGISTER_FORM_DEFAULT_VALUES);
    onSuccess(values);
  };

  return {
    methods,
    onSubmit: methods.handleSubmit(submitForm),
  };
};

// Context accessor used by section components, to avoid prop drilling
export const useRegisterFormContext = () => useFormContext<TRegisterForm>();
