import { ShieldXIcon } from "lucide-react";
import { Link } from "react-router";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

// Rendered by RequireRole when the signed-in user's role ranks too low.
export const AccessDenied = () => (
  <Card className="w-full max-w-sm">
    <CardHeader className="justify-items-center text-center">
      <div className="mb-2 flex size-12 items-center justify-center rounded-full bg-accent text-accent-foreground">
        <ShieldXIcon className="size-5" aria-hidden />
      </div>
      <CardTitle className="text-xl">You don&apos;t have access to this page</CardTitle>
      <CardDescription>If you think you should, ask a store admin.</CardDescription>
    </CardHeader>
    <CardContent className="flex justify-center">
      <Button asChild>
        <Link to="/">Go to the home page</Link>
      </Button>
    </CardContent>
  </Card>
);
