import type { TRegisterForm } from "./register-form.schema";

export type TRegisterFormProps = {
  onSuccess: (values: TRegisterForm) => void;
};
