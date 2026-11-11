import type { TDeleteAccountForm } from "./delete-account-form.schema";

export type TDeleteAccountFormProps = {
  onSuccess: (values: TDeleteAccountForm) => void;
  onCancel: () => void;
};
