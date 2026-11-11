import * as yup from "yup";

import { emailField } from "@/shared/auth/auth.validation";

export const forgotPasswordFormSchema = yup.object({
  email: emailField,
});

export type TForgotPasswordForm = yup.InferType<typeof forgotPasswordFormSchema>;

export const FORGOT_PASSWORD_FORM_DEFAULT_VALUES: TForgotPasswordForm = { email: "" };
