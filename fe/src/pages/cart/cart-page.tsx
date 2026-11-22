import { Link } from "react-router";

import { useCart } from "@/api/cart";
import { CartLine } from "@/components/cart/cart-line";
import { CartSummary } from "@/components/cart/cart-summary";
import { CheckoutInProgress } from "@/components/cart/checkout-in-progress";
import { cartCopy } from "@/shared/cart";
import { QueryState } from "@/shared/query-state";

export const CartPage = () => {
  const cart = useCart();

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-8 sm:py-12">
      <h1 className="text-2xl font-semibold">Your cart</h1>

      <QueryState
        query={cart}
        isEmpty={(data) => data.items.length === 0}
        emptyMessage={
          <>
            {cartCopy.emptyTitle}.{" "}
            <Link to="/" className="font-medium text-foreground underline underline-offset-4">
              {cartCopy.emptyAction}
            </Link>
          </>
        }
        errorMessage="We couldn't load your cart."
      >
        {(data) => (
          <div className="flex flex-col gap-6">
            {data.activeCheckout && (
              <CheckoutInProgress activeCheckout={data.activeCheckout} serverNow={data.serverNow} />
            )}
            <div className="grid items-start gap-6 lg:grid-cols-[1fr_20rem]">
              <ul className="flex flex-col gap-3" aria-label="Cart items">
                {data.items.map((line) => (
                  <CartLine key={line.productId} line={line} readOnly={data.activeCheckout !== null} />
                ))}
              </ul>
              <CartSummary cart={data} />
            </div>
          </div>
        )}
      </QueryState>
    </main>
  );
};
