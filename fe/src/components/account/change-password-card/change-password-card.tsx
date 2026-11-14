import { toast } from "sonner";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChangePasswordForm } from "@/components/account/change-password-form";

export const ChangePasswordCard = () => {
  const handleSuccess = () =>
    toast.success("Password changed", {
      description: "You were logged out everywhere else.",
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
