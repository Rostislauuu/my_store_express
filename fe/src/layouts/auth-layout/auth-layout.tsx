import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

type TAuthLayoutProps = {
  icon: LucideIcon;
  title: string;
  description?: ReactNode;
  footer?: ReactNode;
  children?: ReactNode;
};

export const AuthLayout = ({ icon: Icon, title, description, footer, children }: TAuthLayoutProps) => (
  <main className="flex flex-1 items-start justify-center px-4 py-10 sm:py-16">
    <Card className="w-full max-w-sm shadow-sm">
      <CardHeader className="justify-items-center text-center">
        <div className="mb-2 flex size-12 items-center justify-center rounded-full bg-primary/40 text-primary-foreground">
          <Icon className="size-5" aria-hidden />
        </div>
        <CardTitle className="text-xl">{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      {children && <CardContent className="flex flex-col gap-6">{children}</CardContent>}
      {footer && (
        <CardFooter className="justify-center text-center text-sm text-muted-foreground">
          {footer}
        </CardFooter>
      )}
    </Card>
  </main>
);
