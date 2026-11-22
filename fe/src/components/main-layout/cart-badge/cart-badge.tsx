import { ShoppingCartIcon } from "lucide-react";
import { Link } from "react-router";

import { useCart } from "@/api/cart";
import { Button } from "@/components/ui/button";

// Header link with the count as text: "Cart (3)". Rendered only while signed in.
export const CartBadge = () => {
  const { data: cart } = useCart();

  return (
    <Button asChild variant="ghost" size="sm">
      <Link to="/cart">
        <ShoppingCartIcon data-icon="inline-start" aria-hidden />
        Cart ({cart?.itemCount ?? 0})
      </Link>
    </Button>
  );
};
