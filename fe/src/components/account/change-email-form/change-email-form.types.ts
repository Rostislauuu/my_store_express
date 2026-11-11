import type { TChangeEmailForm } from "./change-email-form.schema";

export type TChangeEmailFormProps = {
  onSuccess: (values: TChangeEmailForm) => void;
};
