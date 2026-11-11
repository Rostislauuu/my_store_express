import * as yup from "yup";

import { emailField, newPasswordField } from "@/shared/auth/auth.validation";

export const registerFormSchema = yup.object({
  name: yup
    .string()
    .trim()
    .required("Enter your name")
    .max(80, "Name must be 80 characters or fewer"),
  email: emailField,
  password: newPasswordField.test(
    "not-email",
    "Your password can't be your email",
    function (value) {
      const email = String(this.parent.email ?? "").trim().toLowerCase();
      return !email || String(value ?? "").toLowerCase() !== email;
    },
  ),
});

export type TRegisterForm = yup.InferType<typeof registerFormSchema>;

export const REGISTER_FORM_DEFAULT_VALUES: TRegisterForm = { name: "", email: "", password: "" };
