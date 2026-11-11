import { BadgeCheckIcon, CircleAlertIcon } from "lucide-react";
import { toast } from "sonner";

import { ROLE_LABELS, type TApiUser } from "@/api/auth";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DateTime } from "@/shared/date-time";
import { UI_PREVIEW_NOTE } from "@/shared/auth/auth.constants";

type TProfileCardProps = { user: TApiUser };

export const ProfileCard = ({ user }: TProfileCardProps) => {
  const handleResendClick = () =>
    toast.success(`We've sent a new link to ${user.email}`, { description: UI_PREVIEW_NOTE });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Profile</CardTitle>
        <CardDescription>Your details as the store sees them.</CardDescription>
      </CardHeader>
      <CardContent>
        <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[auto_1fr]">
          <dt className="text-muted-foreground">Name</dt>
          <dd className="font-medium">{user.name}</dd>

          <dt className="text-muted-foreground">Email</dt>
          <dd className="flex flex-wrap items-center gap-2">
            <span className="font-medium break-all">{user.email}</span>
            {user.emailVerified ? (
              <Badge variant="secondary">
                <BadgeCheckIcon data-icon="inline-start" />
                Verified
              </Badge>
            ) : (
              <>
                <Badge variant="outline">
                  <CircleAlertIcon data-icon="inline-start" />
                  Not verified
                </Badge>
                <Button variant="link" size="sm" className="h-auto px-0 text-primary-foreground" onClick={handleResendClick}>
                  Resend verification link
                </Button>
              </>
            )}
          </dd>

          <dt className="text-muted-foreground">Role</dt>
          <dd>{ROLE_LABELS[user.role]}</dd>

          <dt className="text-muted-foreground">Member since</dt>
          <dd>
            <DateTime value={user.createdAt} dateOnly />
          </dd>
        </dl>
      </CardContent>
    </Card>
  );
};
