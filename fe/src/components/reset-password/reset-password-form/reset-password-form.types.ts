import type { TResetPasswordForm } from "./reset-password-form.schema";

export type TResetPasswordFormProps = {
  onSuccess: (values: TResetPasswordForm) => void;
};
