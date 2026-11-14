import { useState } from "react";
import { TrashIcon } from "lucide-react";
import { useNavigate } from "react-router";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { clearSession } from "@/api/auth";
import { DeleteAccountForm } from "@/components/account/delete-account-form";

const CONSEQUENCES = [
  "You're logged out and can't log in again.",
  "Your cart and any items on hold are released.",
  "Confirmed orders are kept for our records, without your name or email.",
];

export const DeleteAccountCard = () => {
  const navigate = useNavigate();
  const [isOpen, setIsOpen] = useState(false);

  const handleSuccess = async () => {
    setIsOpen(false);
    // Leave the private page first: clearing the session on it would send
    // PrivateLayout to the login page instead. flushSync commits the navigation
    // now; as a transition, the session update would render first.
    await navigate("/", { replace: true, flushSync: true });
    clearSession();
    toast.success("Your account was deleted");
  };

  return (
    <Card className="border-destructive/30">
      <CardHeader>
        <CardTitle>Delete account</CardTitle>
        <CardDescription>This can&apos;t be undone.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col items-start gap-4">
        <ul className="ml-4 list-disc space-y-1 text-sm text-muted-foreground">
          {CONSEQUENCES.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        <AlertDialog open={isOpen} onOpenChange={setIsOpen}>
          <AlertDialogTrigger asChild>
            <Button variant="destructive">
              <TrashIcon data-icon="inline-start" />
              Delete account
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete your account?</AlertDialogTitle>
              <AlertDialogDescription>
                This permanently deletes your account and can&apos;t be undone. Enter your password to confirm.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <DeleteAccountForm onSuccess={handleSuccess} onCancel={() => setIsOpen(false)} />
          </AlertDialogContent>
        </AlertDialog>
      </CardContent>
    </Card>
  );
};
