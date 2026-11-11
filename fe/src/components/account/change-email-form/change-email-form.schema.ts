import * as yup from "yup";

import { emailField } from "@/shared/auth/auth.validation";

export const changeEmailFormSchema = yup.object({
  newEmail: emailField,
  password: yup.string().required("Enter your password to confirm"),
});

export type TChangeEmailForm = yup.InferType<typeof changeEmailFormSchema>;

export const CHANGE_EMAIL_FORM_DEFAULT_VALUES: TChangeEmailForm = { newEmail: "", password: "" };
