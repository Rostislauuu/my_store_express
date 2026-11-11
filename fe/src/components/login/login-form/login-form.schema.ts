import * as yup from "yup";

import { emailField } from "@/shared/auth/auth.validation";

export const loginFormSchema = yup.object({
  email: emailField,
  password: yup.string().required("Enter your password"),
});

export type TLoginForm = yup.InferType<typeof loginFormSchema>;

export const LOGIN_FORM_DEFAULT_VALUES: TLoginForm = { email: "", password: "" };
