import { StarIcon } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

type TTopBadgeProps = {
  className?: string;
};

// A top item (isTop, ITEMS_DFA 4.5): a filled star and the word "Top", so it never relies on the
// star or the colour alone. On product cards, the product page and the staff Items table.
export const TopBadge = ({ className }: TTopBadgeProps) => (
  <Badge className={cn("bg-accent text-accent-foreground", className)}>
    <StarIcon data-icon="inline-start" className="fill-current" aria-hidden />
    Top
  </Badge>
);
