import type { TForgotPasswordForm } from "./forgot-password-form.schema";

export type TForgotPasswordFormProps = {
  onSuccess: (values: TForgotPasswordForm) => void;
};
