import * as yup from "yup";

import { confirmPasswordField, newPasswordField } from "@/shared/auth/auth.validation";

export const changePasswordFormSchema = yup.object({
  currentPassword: yup.string().required("Enter your current password"),
  newPassword: newPasswordField.notOneOf(
    [yup.ref("currentPassword")],
    "Choose a password you aren't using now",
  ),
  confirmPassword: confirmPasswordField("newPassword"),
});

export type TChangePasswordForm = yup.InferType<typeof changePasswordFormSchema>;

export const CHANGE_PASSWORD_FORM_DEFAULT_VALUES: TChangePasswordForm = { currentPassword: "", newPassword: "", confirmPassword: "" };
