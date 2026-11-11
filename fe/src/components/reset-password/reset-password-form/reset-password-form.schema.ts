import * as yup from "yup";

import { confirmPasswordField, newPasswordField } from "@/shared/auth/auth.validation";

export const resetPasswordFormSchema = yup.object({
  newPassword: newPasswordField,
  confirmPassword: confirmPasswordField("newPassword"),
});

export type TResetPasswordForm = yup.InferType<typeof resetPasswordFormSchema>;

export const RESET_PASSWORD_FORM_DEFAULT_VALUES: TResetPasswordForm = { newPassword: "", confirmPassword: "" };
