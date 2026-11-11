import { CircleAlertIcon } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";

type TFormRootErrorProps = { message?: string };

// Form-level server error (errors.root.server), e.g. INVALID_CREDENTIALS.
export const FormRootError = ({ message }: TFormRootErrorProps) => {
  if (!message) return null;

  return (
    <Alert variant="destructive">
      <CircleAlertIcon />
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  );
};
