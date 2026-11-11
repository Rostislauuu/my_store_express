import * as yup from "yup";


export const deleteAccountFormSchema = yup.object({
  password: yup.string().required("Enter your password to confirm"),
});

export type TDeleteAccountForm = yup.InferType<typeof deleteAccountFormSchema>;

export const DELETE_ACCOUNT_FORM_DEFAULT_VALUES: TDeleteAccountForm = { password: "" };
