import * as yup from "yup";

// Rules from AUTH_DFA section 2: 8 to 128 characters, no composition rules.
export const PASSWORD_HINT = "8 to 128 characters. A short phrase works well.";

export const emailField = yup
  .string()
  .trim()
  .required("Enter your email")
  .email("Enter a valid email address")
  .max(254, "Email must be 254 characters or fewer");

export const newPasswordField = yup
  .string()
  .required("Enter a password")
  .min(8, "Use at least 8 characters")
  .max(128, "Use 128 characters or fewer");

export const confirmPasswordField = (passwordField: string) =>
  yup
    .string()
    .required("Repeat the new password")
    .oneOf([yup.ref(passwordField)], "Passwords don't match");
