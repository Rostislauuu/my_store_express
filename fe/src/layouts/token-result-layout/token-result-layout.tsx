import type { ReactNode } from "react";
import { CircleCheckIcon, CircleXIcon, LoaderCircleIcon } from "lucide-react";
import { Link } from "react-router";

import { Button } from "@/components/ui/button";
import { AuthLayout } from "@/layouts/auth-layout";
import type { TTokenStatus } from "@/shared/auth/use-token-submit";

type TTokenResultCopy = {
  title: string;
  description: ReactNode;
  action?: { label: string; to: string };
};

type TTokenResultLayoutProps = {
  status: TTokenStatus;
  copy: Record<TTokenStatus, TTokenResultCopy>;
};

const ICONS = {
  pending: LoaderCircleIcon,
  success: CircleCheckIcon,
  error: CircleXIcon,
};

export const TokenResultLayout = ({ status, copy }: TTokenResultLayoutProps) => {
  const { title, description, action } = copy[status];

  return (
    <div aria-live="polite" aria-busy={status === "pending"} className="contents">
      <AuthLayout icon={ICONS[status]} title={title} description={description}>
        {action && (
          <Button asChild variant={status === "error" ? "outline" : "default"}>
            <Link to={action.to}>{action.label}</Link>
          </Button>
        )}
      </AuthLayout>
    </div>
  );
};
