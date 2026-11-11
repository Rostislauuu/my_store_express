import { toast } from "sonner";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { UI_PREVIEW_NOTE } from "@/shared/auth/auth.constants";
import { ChangePasswordForm } from "@/components/account/change-password-form";

export const ChangePasswordCard = () => {
  const handleSuccess = () =>
    toast.success("Password changed", {
      description: UI_PREVIEW_NOTE,
    });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Password</CardTitle>
        <CardDescription>Enter your current password to choose a new one.</CardDescription>
      </CardHeader>
      <CardContent>
        <ChangePasswordForm onSuccess={handleSuccess} />
      </CardContent>
    </Card>
  );
};
