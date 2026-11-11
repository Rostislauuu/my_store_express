import { useMe } from "@/api/auth";
import { QueryState } from "@/shared/query-state";
import { ChangeEmailCard } from "@/components/account/change-email-card";
import { ChangePasswordCard } from "@/components/account/change-password-card";
import { DeleteAccountCard } from "@/components/account/delete-account-card";
import { ProfileCard } from "@/components/account/profile-card";

export const AccountPage = () => {
  // requireAuthLoader has already loaded the signed-in user into this query.
  const me = useMe();

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-8 sm:py-12">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Your account</h1>
        <p className="text-muted-foreground">Manage your details and password.</p>
      </div>

      <QueryState query={me}>{(user) => user && <ProfileCard user={user} />}</QueryState>
      <ChangeEmailCard />
      <ChangePasswordCard />
      <DeleteAccountCard />
    </main>
  );
};
