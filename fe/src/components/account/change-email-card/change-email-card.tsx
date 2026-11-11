import { useState } from "react";
import { MailCheckIcon } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChangeEmailForm } from "@/components/account/change-email-form";
import type { TChangeEmailForm } from "@/components/account/change-email-form/change-email-form.schema";

export const ChangeEmailCard = () => {
  const [sentTo, setSentTo] = useState<string | null>(null);

  const handleSuccess = ({ newEmail }: TChangeEmailForm) => setSentTo(newEmail);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Email</CardTitle>
        <CardDescription>
          We&apos;ll send a confirmation link to the new address. Your email stays the same until you open it.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {sentTo && (
          <Alert>
            <MailCheckIcon />
            <AlertDescription>
              Check <span className="font-medium text-foreground">{sentTo}</span> for a confirmation link. It works for 1 hour.
            </AlertDescription>
          </Alert>
        )}
        <ChangeEmailForm onSuccess={handleSuccess} />
      </CardContent>
    </Card>
  );
};
