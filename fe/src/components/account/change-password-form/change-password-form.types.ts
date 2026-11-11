import type { TChangePasswordForm } from "./change-password-form.schema";

export type TChangePasswordFormProps = {
  onSuccess: (values: TChangePasswordForm) => void;
};
