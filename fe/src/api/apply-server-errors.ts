import { isAxiosError } from "axios";
import type { FieldPath, FieldValues, UseFormSetError } from "react-hook-form";

// The API's single error shape: { error: { code, message, fields? } }.
type TApiFieldError = { field: string; message: string };

export type TApiErrorBody = {
  error?: { code?: string; message?: string; fields?: TApiFieldError[] };
};

const FALLBACK_MESSAGE = "Something went wrong. Please try again.";
const OFFLINE_MESSAGE = "We couldn't reach the store. Check your connection and try again.";

export const getApiError = (error: unknown) =>
  isAxiosError<TApiErrorBody>(error) ? error.response?.data?.error : undefined;

// The message to show for a failure that isn't about one field: the API's own
// message (wrong password, too many attempts), or a generic one.
export const getApiErrorMessage = (error: unknown) => {
  if (isAxiosError(error) && !error.response) return OFFLINE_MESSAGE;
  return getApiError(error)?.message ?? FALLBACK_MESSAGE;
};

/**
 * Puts each `fields` entry on its form field, and everything else on
 * `root.server`. Field names the form doesn't have (a link's token, say) go to
 * root.server too, so no message is lost. fieldMap renames API fields to form
 * fields where they differ ({ priceCents: "price" }). Several messages for one
 * field (one per refused picture) are joined.
 */
export const applyServerErrors = <T extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<T>,
  formFields: readonly string[],
  fieldMap: Readonly<Record<string, string>> = {},
) => {
  const fieldErrors = (getApiError(error)?.fields ?? []).map(({ field, message }) => ({
    field: fieldMap[field] ?? field,
    message,
  }));
  const known = fieldErrors.filter(({ field }) => formFields.includes(field));
  const unknown = fieldErrors.filter(({ field }) => !formFields.includes(field));

  const messagesByField = new Map<string, string[]>();
  for (const { field, message } of known) {
    messagesByField.set(field, [...(messagesByField.get(field) ?? []), message]);
  }
  [...messagesByField].forEach(([field, messages], index) => {
    setError(field as FieldPath<T>, { message: messages.join(" ") }, { shouldFocus: index === 0 });
  });

  if (known.length === 0 || unknown.length > 0) {
    setError("root.server", {
      message: unknown.length > 0 ? unknown.map(({ message }) => message).join(" ") : getApiErrorMessage(error),
    });
  }
};
