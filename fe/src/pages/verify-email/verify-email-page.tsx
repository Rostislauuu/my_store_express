import { useSearchParams } from "react-router";

import { authKeys, verifyEmail } from "@/api/auth";
import { queryClient } from "@/api/query-client";
import { TokenResultLayout } from "@/layouts/token-result-layout";
import { useTokenSubmit } from "@/shared/auth/use-token-submit";

export const VerifyEmailPage = () => {
  const [searchParams] = useSearchParams();
  const status = useTokenSubmit(searchParams.get("token"), async (token) => {
    await verifyEmail(token);
    // The link may be opened while signed in: emailVerified changes.
    await queryClient.invalidateQueries({ queryKey: authKeys.me });
  });

  return (
    <TokenResultLayout
      status={status}
      copy={{
        pending: {
          title: "Verifying your email…",
          description: "This only takes a moment.",
        },
        success: {
          title: "Email verified",
          description: "Thanks! You can now check out.",
          action: { label: "Continue shopping", to: "/" },
        },
        error: {
          title: "This link doesn't work",
          description:
            "Verification links work once and expire after 24 hours. You can send a new one from your account.",
          action: { label: "Go to your account", to: "/account" },
        },
      }}
    />
  );
};
