import { useSearchParams } from "react-router";

import { TokenResultLayout } from "@/layouts/token-result-layout";
import { useTokenSubmit } from "@/shared/auth/use-token-submit";

export const ConfirmEmailChangePage = () => {
  const [searchParams] = useSearchParams();
  const status = useTokenSubmit(searchParams.get("token"));

  return (
    <TokenResultLayout
      status={status}
      copy={{
        pending: {
          title: "Confirming your new email…",
          description: "This only takes a moment.",
        },
        success: {
          title: "Email changed",
          description: "From now on, log in and get order emails at your new address.",
          action: { label: "Go to your account", to: "/account" },
        },
        error: {
          title: "This link doesn't work",
          description:
            "Confirmation links work once and expire after 1 hour, or the address is now used by another account. Start the change again from your account.",
          action: { label: "Go to your account", to: "/account" },
        },
      }}
    />
  );
};
