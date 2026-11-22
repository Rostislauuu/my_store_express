import { useState } from "react";
import { ShoppingCartIcon } from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router";
import { toast } from "sonner";

import { getApiErrorMessage } from "@/api/apply-server-errors";
import { getCartApiError, useAddToCart } from "@/api/cart";
import { refreshProducts, type TApiProduct } from "@/api/products";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { addToCartCopy, addToCartRefusal, type TAddToCartRefusal } from "@/shared/cart";
import { stockLevel } from "@/shared/products";

type TAddToCartButtonProps = {
  /** Status and available decide whether it can be added; a product card's or the product page's live values. */
  product: Pick<TApiProduct, "id" | "name" | "status" | "available">;
  signedIn: boolean;
  /** How many to add: 1 from a card, the stepper's value on the product page. */
  quantity?: number;
  onAdded?: () => void;
  className?: string;
};

// Adds to the cart from a product card (ITEMS_DFA 3.5) and the product page (CART_DFA 3.1).
// The server decides: no optimistic update, and a refusal is shown under the button, not as a
// generic toast.
export const AddToCartButton = ({ product, signedIn, quantity = 1, onAdded, className }: TAddToCartButtonProps) => {
  const navigate = useNavigate();
  const location = useLocation();
  const add = useAddToCart();
  const [refusal, setRefusal] = useState<TAddToCartRefusal | null>(null);

  const level = stockLevel(product);
  if (level === "discontinued" || level === "out") {
    return (
      <Button type="button" variant="outline" disabled className={cn("w-full", className)}>
        {level === "discontinued" ? addToCartCopy.discontinued : addToCartCopy.outOfStock}
      </Button>
    );
  }

  const handleClick = () => {
    if (!signedIn) {
      // Back to this same filtered page after logging in. The add isn't replayed: nothing
      // lands in a cart without a click.
      navigate(`/login?${new URLSearchParams({ redirect: `${location.pathname}${location.search}` })}`);
      return;
    }
    setRefusal(null);
    add.mutate(
      { productId: product.id, quantity },
      {
        onSuccess: () => {
          toast.success(addToCartCopy.added(product.name, quantity), {
            action: { label: addToCartCopy.viewCart, onClick: () => navigate("/cart") },
          });
          onAdded?.();
        },
        onError: (error) => {
          const known = addToCartRefusal(getCartApiError(error));
          setRefusal(known ?? { text: getApiErrorMessage(error), staleProduct: false });
          // The card or page showed stock or a status that has changed since: show the current one.
          if (known?.staleProduct) void refreshProducts();
        },
      },
    );
  };

  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <Button type="button" className="w-full" onClick={handleClick} disabled={add.isPending}>
        <ShoppingCartIcon data-icon="inline-start" aria-hidden />
        {add.isPending ? addToCartCopy.adding : addToCartCopy.add}
      </Button>
      <p role="status" className="text-sm text-destructive empty:hidden">
        {refusal?.text}
        {refusal?.link && (
          <>
            {" "}
            <Link to={refusal.link.to} className="font-medium underline underline-offset-4">
              {refusal.link.label}
            </Link>
          </>
        )}
      </p>
    </div>
  );
};
