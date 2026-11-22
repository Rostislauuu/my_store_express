import { useState } from "react";
import { Link } from "react-router";

import type { TApiProduct } from "@/api/products";
import { AddToCartButton } from "@/components/add-to-cart-button";
import { QuantityStepper } from "@/components/quantity-stepper";
import { Button } from "@/components/ui/button";
import { addToCartCopy } from "@/shared/cart";
import { stockLevel } from "@/shared/products";

/** The most of one item a cart line holds (CART_DFA: quantity 1 to 99). */
const MAX_PER_LINE = 99;

type TProductPurchaseProps = {
  /** With live status and available, from the availability query when it has answered. */
  product: Pick<TApiProduct, "id" | "name" | "status" | "available">;
  signedIn: boolean;
  /** How many the signed-in customer already has in the cart. */
  inCart: number;
};

// Quantity and "Add to cart" on the product page (CART_DFA 3.1, 4.5). The stepper stops at what
// one more add can take: what's left, and 99 per line, minus what's already in the cart. The
// server still decides; a refusal shows under the button and refetches availability.
export const ProductPurchase = ({ product, signedIn, inCart }: TProductPurchaseProps) => {
  const [quantity, setQuantity] = useState(1);
  const level = stockLevel(product);
  const canBuy = level !== "discontinued" && level !== "out";
  const room = Math.min(product.available, MAX_PER_LINE) - inCart;

  if (canBuy && room <= 0) {
    return (
      <div className="flex flex-col items-start gap-2">
        <p className="text-sm text-muted-foreground">
          {inCart >= MAX_PER_LINE ? addToCartCopy.mostPerItem(MAX_PER_LINE) : addToCartCopy.allInCart(product.available)}
        </p>
        <Button asChild variant="outline">
          <Link to="/cart">{addToCartCopy.viewCart}</Link>
        </Button>
      </div>
    );
  }

  // Stock can drop while the page is open: never ask for more than now fits.
  const value = Math.min(quantity, Math.max(room, 1));

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
      {canBuy && <QuantityStepper value={value} onChange={setQuantity} min={1} max={room} />}
      <AddToCartButton
        product={product}
        signedIn={signedIn}
        quantity={value}
        onAdded={() => setQuantity(1)}
        className="sm:flex-1"
      />
    </div>
  );
};
