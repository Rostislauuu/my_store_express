import type { TLoginForm } from "./login-form.schema";

export type TLoginFormProps = {
  onSuccess: (values: TLoginForm) => void;
};
