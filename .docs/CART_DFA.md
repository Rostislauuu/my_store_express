# DFA: Shopping Cart with Stock Awareness

**Feature:** cart, checkout hold (reservation) and purchase for `my_store`, with no payment provider
**Template:** [COAX DFA](https://coaxsoft.github.io/coax_dfa)
**Status:** draft, 2026-11-14. Needs a backend colleague's review before M5 (CART-10)
**Guide references:** section 5 (cart design), section 6 (PoC), sections 7.3 to 7.6 (pages, line states, checkout, freshness), section 8.2 (Redis rule), section 10 rows CART-1 to CART-12, SEQ-7 to SEQ-10, SEQ-14, SEQ-18, SEQ-20, TEST-1, MAIL-6, FE-5 to FE-10
**Depends on:** `AUTH_DFA.md` stage A (`requireAuth`, `requireVerifiedEmail`), the email outbox (AUTH_DFA 4.6), and the catalog's `products` table (M2)

---

## How the well-known stores do it

**The cart holds no stock.** In retail carts, the cart is a list of what the customer intends to buy, and changes are pointed out when the customer looks at it. Shopify holds inventory only while a payment is processed, not while items sit in carts ([Shopify Engineering](https://shopify.engineering/scaling-inventory-reservations)), and Amazon shoppers report a cart notice when a price changes. `my_store` does the same: adding to the cart touches no stock, and every line is recomputed on read and explains its own change ("Only 1 left", "Price changed from $50 to $60").

**Left out, on purpose:** guest carts and merging them at sign-in, "save for later", partial checkout, holding stock when an item is added to the cart, and selling stock that isn't there with a cancellation afterwards. Each would add rules that none of the five situations need. Overselling also breaks CART-6.

---

## Decisions at a glance

| Topic | Decision | Rejected alternative, and why |
|---|---|---|
| When stock is held | Only from checkout until the customer clicks "Buy", as a `reservation` that expires after 15 minutes | Holding stock on add-to-cart: idle carts lock sellable stock for weeks, and anyone can drain a product (guide 5.5) |
| Payment | None. No Stripe or any other provider, and nothing is charged. "Buy" on the checkout page confirms the hold, and that's the purchase. The hold stays because the card requires checkout to hold stock (CART-4, CART-11), and it's where a provider would plug in later | A payment provider: not on the card, and it adds webhooks, refunds and a state between held and sold. Buying straight from the cart: drops the hold the card asks for |
| Cart state | Derived on every read from the line and the product. Only the customer's own requests and a purchase change cart lines | A job that adjusts quantities to stock: a silent change (CART-8) |
| Carts per customer | Exactly one, created by the first add, never expires | Expiring or archived carts: it holds no stock and there's one per customer, so there's nothing to clean up |
| Addressing a line | `/cart/items/:productId`, always inside the caller's own cart | `/cart/items/:lineId`: every handler would need an ownership check, and a missed check exposes other people's carts |
| Add and increase | Refused above the current availability (`409 INSUFFICIENT_STOCK`). Decreasing and removing are always allowed | Accepting any quantity: the line would be blocked the moment it was added |
| Checkout scope | The whole cart, all or nothing | Partial checkout: needs a "which lines" choice and leaves half-held carts |
| Who gets the last unit | One transaction locks the product rows (`SELECT … FOR UPDATE`, in id order), checks every line on the locked rows, then raises `reserved` | One conditional `UPDATE … WHERE on_hand - reserved >= :qty` per line (the guide's first draft): it only shows which line failed first, so the reasons for the other lines need a second read |
| Last line of defense | `CHECK (reserved >= 0 AND reserved <= on_hand)` on `products` | Trusting application code alone |
| Seen price is paid price | Checkout sends the price each line showed, and the server compares it on the locked product row. Any difference, up or down, even one saved a second before the click, blocks with `PRICE_CHANGED` and the current price. The hold then locks the price, so "Buy" has nothing left to compare | Charging the current price (guide 5.5). Letting decreases through: a second rule for a rare case |
| Cart during a hold | A live hold freezes the cart: edits answer `409 CHECKOUT_IN_PROGRESS` until the hold is bought, cancelled or expired | Editing during a hold: the cart and the hold drift apart, and the purchase would have to reconcile them |
| After the purchase | The bought lines are deleted from the cart in the same transaction. The confirmed reservation is the order | A separate `orders` table: it would copy the reservation and its items, with nothing new while there's no payment |
| Ending holds | `releaseExpired()` every minute with `SKIP LOCKED`, inside the API until M7, then in the worker. "Buy" checks `expires_at` itself | Relying on the job for correctness: a late job would let an expired hold be bought |
| Situation 4 emails | Queued in the transaction that discontinues the product, one per cart owner | A `notify-discontinued-carts` job: needs a "notified" marker and a schedule for the same result |
| Redis | Not used anywhere on the cart or checkout path | A cached stock count deciding who gets the last unit (guide 8.2) |
| Reservation id | `uuid` | A sequential id in `/orders/:id` reveals sales volume |

---

## 1. Feature Description

### 1.1 Why?

The card asks for the backend of a shopping cart where stock changes constantly: other customers buy, staff restock, products are discontinued. The cart has to be honest about what the customer can actually buy, sell no unit twice, and sell at the price the customer saw.

### 1.2 Goal

- A signed-in customer adds a product with a quantity, changes the quantity, or removes it (CART-1, CART-2).
- The cart shows each line's current price and availability, and what changed since the customer last looked (CART-3, CART-8).
- "Checkout" turns the whole cart into a 15-minute hold on real stock, or refuses with a reason for every line that can't be held (CART-4, CART-5).
- Two customers can't both get the last unit (CART-6), and the price on screen at checkout is the price paid (CART-7).
- "Buy" confirms the hold, and the confirmed hold is the order. No payment provider is involved and nothing is charged: the purchase is recorded at the locked prices.
- The reservation step runs and is tested without HTTP or the front end (CART-11).

### 1.3 States

#### Cart line (derived on every read, never stored)

`available = on_hand - reserved + heldByMe`, where `heldByMe` is this product's quantity in the customer's own `pending` hold (0 without one). Without it, a customer would see their own hold as "reserved by another customer".

| Check, in order | `state` | Blocks checkout |
|---|---|---|
| `status = 'discontinued'` | `DISCONTINUED` | Yes |
| `available >= quantity` | `AVAILABLE` | No |
| `available > 0` | `INSUFFICIENT_STOCK` | Yes |
| Other customers hold some (`reserved - heldByMe > 0`) | `HELD_BY_OTHERS` | Yes |
| Otherwise | `OUT_OF_STOCK` | Yes |

Price is checked separately: `previousPriceCents` is `last_seen_price` when it differs from the current `price`, otherwise `null`. It never blocks checkout, but the current price is what the line shows, and checkout sends exactly that price back. One pure function, `evaluateLine()`, makes this decision for both `GET /cart` and checkout, so the cart view and the checkout can't disagree about the rules.

#### Cart

The cart has no status column. "In checkout" means the customer has a live hold (`pending` and not past `expires_at`).

```mermaid
stateDiagram-v2
    [*] --> Empty
    Empty --> Shopping: add item
    Shopping --> Shopping: add, change, remove, acknowledge a price, or a refused checkout
    Shopping --> Empty: remove the last item
    Shopping --> InCheckout: checkout succeeds (hold created)
    InCheckout --> Shopping: cancel, or the hold expires (lines unchanged)
    InCheckout --> Empty: buy (bought lines deleted)
```

#### Reservation (`reservations.status`)

```mermaid
stateDiagram-v2
    [*] --> pending: POST /cart/checkout
    pending --> confirmed: buy before expires_at
    pending --> released: customer cancels, or deletes the account
    pending --> expired: expires_at passed (sweep, or the owner's next checkout)
    confirmed --> [*]
    released --> [*]
    expired --> [*]
```

| Transition | `products.reserved` | `products.on_hand` | Cart |
|---|---|---|---|
| → `pending` | `+ quantity` | unchanged | Frozen |
| `pending` → `confirmed` | `- quantity` | `- quantity` | Bought lines deleted |
| `pending` → `released` or `expired` | `- quantity` | unchanged | Unfrozen, lines unchanged |

A `pending` hold past `expires_at` already counts as expired wherever it's read: `GET /reservations/:id` reports `expired`, "Buy" refuses it, and the cart is editable again. Its stock returns when the sweep writes the status, within a minute.

### 1.4 The five situations

| # | Situation | What happens, and when the customer finds out |
|---|---|---|
| 1 | 3 in the cart yesterday, 1 left today | The line keeps quantity 3 and shows `INSUFFICIENT_STOCK` with `available: 1`: "Only 1 left. You have 3 in your cart." Actions: "Reduce to 1" or "Remove". Checkout stays disabled until the customer chooses. Nothing is changed for them (CART-8) |
| 2 | Two customers, last unit, both click checkout | Both lines show `AVAILABLE`. The product row lock orders the two transactions. The first gets `201` and a hold. The second waits milliseconds for the lock, reads the committed `reserved`, and gets `409 CHECKOUT_BLOCKED` naming the product, `requested: 1`, `available: 0`, reason `HELD_BY_OTHERS`, as the answer to their own click. Their line then says "Reserved by another customer. It may come back within 15 minutes." If the first hold is cancelled or expires, the unit is back within a minute and the line turns `AVAILABLE` on the next refetch (sequence 3.4) |
| 3 | Price went from $50 to $60 while in the cart | The line shows $60 with "Price changed from $50.00 to $60.00" and "Got it". The customer pays $60: checkout sends the $60 that was on screen, and the hold locks it. If the price moved again after the page rendered, even a second before the click, checkout answers `409 CHECKOUT_BLOCKED` with `PRICE_CHANGED` and the new price, and holds nothing. `fe` reloads the cart and says which prices changed, and the customer clicks Checkout again. Price changes after the hold don't affect it (sequence 3.5) |
| 4 | Staff discontinue a product that's in 8 carts | A status change, never a delete. The same transaction queues one email to each of the 8 owners. Their lines show `DISCONTINUED`, "No longer sold", and block checkout until removed. Adds and increases are refused. A hold that already includes it can still be bought. Nobody's line is removed for them (sequence 3.7) |
| 5 | Cart left open for 6 weeks | The same lines and quantities. Nothing was held, so nothing expired. When the cart opens, every line is recomputed: price notices against the price the customer last saw (so $50 → $55 → $60 shows "from $50"), availability, and discontinued products. The cart never expires, because it holds no stock and there's only one per customer |

### 1.5 Challenges / Risks

| Risk | Mitigation |
|---|---|
| **A popular product.** Every checkout that includes it waits on its row lock | The transaction is short: one cart lock, one `SELECT … FOR UPDATE`, one `UPDATE` per line, two `INSERT`s, and no network calls. Measured in M9 |
| **Deadlocks** between carts that share products | Products are locked in one statement ordered by id. Every path takes locks in the same order: cart, then reservation, then products. PoC test 5 locks two carts in opposite orders |
| **Double-clicked checkout** | The cart row lock queues the second request, which then finds the live hold and gets `409 CHECKOUT_IN_PROGRESS` with its id, and `fe` goes to that checkout. The partial unique index (one `pending` hold per user) is the backstop |
| **A price change lands just before the click** (saved at 12:00:09, Checkout clicked at 12:00:10) | Checkout compares every rendered price on the locked product row, so a saved change is always seen, and the customer gets `PRICE_CHANGED` with the new price. A change still being saved holds the same row lock, so the two run one after the other: the customer gets either the price they saw or `PRICE_CHANGED`, never a price they didn't see (sequence 3.5) |
| **"Buy" and expiry at the same moment** | Both lock the reservation row. "Buy" requires `expires_at > now()` and the sweep requires `expires_at <= now()`, so exactly one of them wins |
| **An expired hold keeps its stock until the sweep runs** | The sweep runs every minute, so others see `HELD_BY_OTHERS` ("may come back") for up to a minute. Correctness doesn't depend on it: "Buy" checks `expires_at` itself, and the owner's next checkout releases their own expired hold first |
| **The customer's own hold expires during their click** | The checkout finds a `pending` row and answers `CHECKOUT_IN_PROGRESS`. The checkout page then shows "Your hold expired", and the next checkout releases it first. A harmless detour at an exact millisecond |
| **The cart changed in another tab** before checkout | Checkout carries the lines the customer saw. Any difference in products or quantities → `409 CART_CHANGED`, nothing held, refetch |
| **One customer holding all the stock again and again** | One live hold per customer, a per-user `checkoutLimiter`, at most 99 of a product and 50 lines per cart. Bot protection is out of scope |
| **Staff lower stock below what's held** | The `CHECK` constraint rejects it. The catalog answers `409 STOCK_BELOW_RESERVED` with the held count (guide section 11) |
| **Wrong browser clock** | The countdown uses the server's `expiresAt` and `serverNow`, not the browser's absolute time |
| **Account deleted with a live hold** | `deleteAccount` releases it in the same transaction (AUTH_DFA 3.9) |
| **Exact stock is visible** to anyone through `available` | Accepted, as in most small stores. Capping the shown number is a one-line change if it matters later |
| **The race test passes for the wrong reason** | Pool size at least the concurrency level, and a negative control without `FOR UPDATE` that must oversell (guide section 6) |

---

## 2. Non-Functional Requirements

| Attribute | Requirement |
|---|---|
| **Reliability** | No unit is sold twice: locked read, then increment, with a `CHECK` constraint behind it. Checkout is all or nothing. Every hold ends by purchase, cancellation or expiry, and "Buy" enforces the expiry itself. Cart lines change only through the customer's own requests and a purchase |
| **Performance** | `GET /cart` runs two queries whatever the number of lines: lines with products and first image, and the customer's own hold (SEQ-8, SEQ-9). Checkout takes one round of row locks. Target: checkout of a 10-line cart under 50 ms locally, measured in M9 |
| **Security** | Every cart and reservation route needs a session. Cart routes can only reach the caller's own cart. A reservation that isn't the caller's answers `404`, so ids can't be probed. Checkout needs a verified email once `REQUIRE_VERIFIED_EMAIL` is on, and has a per-user rate limit. Prices never come from the client, only the expectation that's compared. The CSRF layers and `middleware/fields.js` apply as everywhere |
| **Scalability** | The API stays stateless. All coordination is Postgres row locks, so any number of API replicas is safe. The sweep uses `SKIP LOCKED`, so two workers never release the same hold. Nothing on this path depends on Redis |
| **Usability** | Every blocked line says why and offers its fix. Checkout reasons appear on the lines, never as a generic toast. The countdown is visible on the checkout page and the cart banner. Works at phone width, and no state is shown by colour alone |
| **Maintainability** | One function decides line state for the view and the checkout. The reservation logic is its own module with no Express dependency, so the PoC runs it directly |
| **Observability** | Each checkout logs its outcome (held, or blocked with reasons) and each sweep logs how many holds it released. M7's `job_runs` records the sweep |

**Not affected:** auth and admin users, apart from `deleteAccount` calling `cart.deleteForUser`. The catalog gains one call (`cart.notifyDiscontinued`) and owns the stock columns.

---

## 3. Sequence Diagrams

### 3.1 Add to cart

```mermaid
sequenceDiagram
    autonumber
    actor C as Customer
    participant FE as fe (product page)
    participant API as be /api/v1/cart
    participant DB as PostgreSQL

    C->>FE: Choose 2, click "Add to cart"
    alt signed out
        FE-->>C: Go to /login?redirect=/products/42
    else signed in
        FE->>API: POST /cart/items {productId: 42, quantity: 2}
        API->>API: requireAuth, validators
        API->>DB: BEGIN, create the cart if missing, lock it (FOR UPDATE)
        alt the customer has a live hold
            API-->>FE: 409 CHECKOUT_IN_PROGRESS {reservationId}
            FE-->>C: "Finish or cancel your checkout first", with a link
        else no such product
            API-->>FE: 404 NOT_FOUND
        else discontinued
            API-->>FE: 409 PRODUCT_UNAVAILABLE
        else already in cart + 2 > available
            API-->>FE: 409 INSUFFICIENT_STOCK {available, inCart}
            FE-->>C: "Only 1 left" under the button
        else ok
            API->>DB: UPSERT cart_items: quantity + 2, last_seen_price = price
            API->>DB: COMMIT
            API-->>FE: 204
            FE->>FE: Invalidate the cart query (header badge refetches)
        end
    end
```

### 3.2 View the cart

```mermaid
sequenceDiagram
    autonumber
    actor C as Customer
    participant FE as fe (/cart)
    participant API as be /api/v1/cart
    participant DB as PostgreSQL

    C->>FE: Open /cart, or come back to the tab
    FE->>API: GET /cart (staleTime 0, refetch on focus)
    API->>DB: Lines JOIN products, first image (one query)
    API->>DB: The customer's pending hold and its items
    API->>API: evaluateLine() per line, previousPriceCents, canCheckout
    API-->>FE: 200 {items, subtotalCents, canCheckout, activeCheckout, serverNow}
    alt activeCheckout is set
        FE-->>C: Lines read-only. Banner "Checkout in progress, 12:30 left" with Continue and Cancel
    else
        FE-->>C: Each line with its message and actions. Checkout button, with the reasons when disabled
    end
```

### 3.3 Checkout and buy

```mermaid
sequenceDiagram
    autonumber
    actor C as Customer
    participant FE as fe
    participant API as be (cart module)
    participant R as reservations module
    participant DB as PostgreSQL

    C->>FE: Click "Checkout" (disabled while in flight)
    FE->>API: POST /cart/checkout {items: [{productId, quantity, expectedPriceCents}]} as rendered
    API->>API: requireAuth, requireVerifiedEmail, checkoutLimiter, validators
    API->>R: releaseExpired({userId}) in its own transaction
    API->>DB: BEGIN, lock the cart
    API->>DB: Any pending hold? Do the cart lines equal the submitted items?
    API->>R: reserveCart({userId, items}, tx)
    R->>DB: SELECT products WHERE id IN (…) ORDER BY id FOR UPDATE
    R->>R: evaluateLine() and price check on every line: no blockers
    R->>DB: UPDATE products SET reserved = reserved + quantity, per line
    R->>DB: INSERT reservation (pending, expires_at = now() + 15 min) and items (locked unit prices)
    API->>DB: Record the checked-out prices as seen, COMMIT
    API-->>FE: 201 {reservation, expiresAt, serverNow}
    FE-->>C: Go to /checkout/:id, countdown from expiresAt − serverNow
    C->>FE: Click "Buy"
    FE->>API: POST /reservations/:id/confirm (no body, no payment provider)
    API->>DB: BEGIN, lock the cart
    API->>R: confirmReservation({userId, reservationId}, tx)
    R->>DB: Lock the reservation: pending and expires_at > now()
    R->>DB: UPDATE products SET on_hand -= quantity, reserved -= quantity (id order)
    R->>DB: status = confirmed, confirmed_at = now()
    API->>DB: DELETE the bought cart lines, COMMIT
    API-->>FE: 200 {reservation}
    FE-->>C: Go to /orders/:id, "Order confirmed"
```

The confirm transaction is the whole purchase: no provider is called and nothing is charged. "Buy" sends nothing to compare, because the hold's prices were checked at checkout and can't change, so the total on the checkout page is the total recorded.

### 3.4 Two customers, last unit

```mermaid
sequenceDiagram
    autonumber
    actor A as Customer A
    actor B as Customer B
    participant API as be
    participant DB as PostgreSQL

    Note over DB: Product 42 has on_hand 1, reserved 0
    par
        A->>API: POST /cart/checkout [42 × 1 at 5000]
    and
        B->>API: POST /cart/checkout [42 × 1 at 5000]
    end
    API->>DB: A: SELECT … FOR UPDATE, gets the row lock
    API->>DB: B: SELECT … FOR UPDATE, waits
    API->>DB: A: available 1 ≥ 1, reserved = 1, INSERT reservation, COMMIT
    API-->>A: 201 {reservation}
    Note over DB: A's lock is released. B's SELECT returns the committed row
    API->>API: B: available 0, others hold 1 → HELD_BY_OTHERS
    API->>DB: B: ROLLBACK, nothing held
    API-->>B: 409 CHECKOUT_BLOCKED [{productId 42, reason HELD_BY_OTHERS, requested 1, available 0}]
    Note over B: Stays on /cart and refetches. The line says it may come back within 15 minutes
    alt A buys
        Note over DB: on_hand 0, reserved 0. B's line becomes OUT_OF_STOCK
    else A cancels, or the hold expires
        Note over DB: reserved 0 within a minute. B's line becomes AVAILABLE on the next refetch
    end
```

At `READ COMMITTED`, a `SELECT … FOR UPDATE` that waited on a lock returns the row as the other transaction committed it, so B decides on fresh numbers. Without `FOR UPDATE`, both would read `reserved = 0`, and that's the negative control in the PoC.

### 3.5 Price changed between render and click

```mermaid
sequenceDiagram
    autonumber
    actor C as Customer
    actor S as Staff
    participant FE as fe (/cart)
    participant API as be
    participant DB as PostgreSQL

    Note over C,DB: Added at $50 (last_seen 5000). Staff raised it to $60 overnight
    C->>FE: Open /cart
    FE->>API: GET /cart
    API-->>FE: line {priceCents 6000, previousPriceCents 5000, state AVAILABLE}
    FE-->>C: "$60.00. Price changed from $50.00", with "Got it"
    opt Got it
        FE->>API: PATCH /cart/items/42 {seenPriceCents: 6000}
        API->>DB: last_seen_price = 6000, only if 6000 is still the price
    end
    S->>API: 12:00:09, price → $65 while the cart still shows $60
    C->>FE: 12:00:10, click Checkout
    FE->>API: POST /cart/checkout [{42, 1, expectedPriceCents 6000}]
    API->>DB: SELECT … FOR UPDATE → price 6500
    API-->>FE: 409 CHECKOUT_BLOCKED [{productId 42, reason PRICE_CHANGED, expectedPriceCents 6000, currentPriceCents 6500}]
    FE->>API: GET /cart (reload)
    FE-->>C: "Prices changed for: Desk lamp. Check the new prices and click Checkout again." The line: "$65.00. Price changed from $60.00". Nothing held
    C->>FE: Checkout again
    FE->>API: POST /cart/checkout [{42, 1, 6500}]
    API-->>FE: 201. reservation_items.unit_price = 6500
    Note over S,DB: Later price changes don't touch the hold. "Buy" records 6500
```

If the staff update is still inside its transaction at the moment of the click, it holds the product's row lock, so checkout's `SELECT … FOR UPDATE` waits for it to commit and then reads $65. If checkout locks the row first, the staff update waits, and the customer gets the $60 they saw, locked in the hold. Either way the held price is one the customer saw on screen.

### 3.6 A hold ends without a purchase

```mermaid
sequenceDiagram
    autonumber
    actor C as Customer
    participant FE as fe (/checkout/:id)
    participant API as be
    participant W as releaseExpired (API interval, worker from M7)
    participant DB as PostgreSQL

    alt Customer cancels
        C->>FE: "Cancel checkout"
        FE->>API: POST /reservations/:id/release
        API->>DB: Lock cart and reservation. reserved -= quantity, status released
        API-->>FE: 204
        FE-->>C: Back to /cart, lines unchanged and editable
    else The timer runs out
        FE-->>C: At 0: "Your hold expired, so nothing was bought." Back to cart
        W->>DB: SELECT pending WHERE expires_at <= now() FOR UPDATE SKIP LOCKED
        W->>DB: Per hold: reserved -= quantity (id order), status expired, COMMIT
    else Buys after expiry (old tab, slow click)
        C->>FE: "Buy"
        FE->>API: POST /reservations/:id/confirm
        API->>DB: Lock the reservation: pending, but expires_at <= now()
        API-->>FE: 409 RESERVATION_CLOSED {status: expired}
        FE-->>C: "Your hold expired, so nothing was bought." Back to cart
    end
```

### 3.7 Staff discontinue a product

```mermaid
sequenceDiagram
    autonumber
    actor S as Staff
    participant API as be /api/v1/staff/products
    participant CM as cart module
    participant DB as PostgreSQL
    participant OB as email outbox
    actor O as 8 cart owners

    S->>API: PATCH /staff/products/42 {status: discontinued}
    API->>DB: BEGIN, UPDATE products SET status = discontinued (was active)
    API->>CM: notifyDiscontinued(42, {transaction})
    CM->>DB: Owners of carts that contain 42
    CM->>DB: enqueueEmail cart-changed, one per owner (8 rows)
    API->>DB: COMMIT
    API-->>S: 200 {product}
    OB->>O: "Desk lamp is no longer sold. It's still in your cart: remove it to check out. A checkout you already started isn't affected."
    Note over O,DB: Their lines now evaluate to DISCONTINUED. Holds already pending can still be bought
```

Setting the status back to `active` needs nothing else: the lines evaluate to their stock state again on the next read.

---

## 4. Actions

Paths are relative to `be/` or `fe/` as labelled. Module dependencies, with no cycles:

```mermaid
flowchart LR
    auth --> cart
    catalog --> cart
    cart --> reservations
    cart --> email
    jobs --> reservations
```

The `reservations` module is the PoC: it knows products and reservations, and nothing about carts or HTTP. The `cart` module owns every route of the flow, including `/reservations/*`, because checkout, purchase and cancellation are the cart's lifecycle.

### 4.1 `be`: data layer

| File | Contents |
|---|---|
| `db/migrations/` | `create-carts`, `create-cart-items`, `create-reservations`, `create-reservation-items`, raw SQL in a transaction (section 6). `products` comes from the catalog in M2 with the stock columns and `CHECK`s in section 6 |
| `src/models/product.js` | Catalog-owned. `availableQuantity` virtual (`onHand - reserved`, SEQ-12), scope `active`. `belongsToMany Cart` through `CartItem` (SEQ-7) |
| `src/models/cart.js` | `belongsTo User`, `hasMany CartItem`. `Cart.lockForUser(userId, transaction)`: `INSERT … ON CONFLICT (user_id) DO NOTHING`, then `SELECT … FOR UPDATE`. Used by every cart write |
| `src/models/cart-item.js` | Composite primary key `(cart_id, product_id)`. `belongsTo Product` |
| `src/models/reservation.js` | `belongsTo User`, `hasMany ReservationItem`. Scopes `pending` and `expiredHolds` (`pending` and `expires_at <= now()`, SEQ-10). `isLive(now)` |
| `src/models/reservation-item.js` | Composite primary key `(reservation_id, product_id)`. `belongsTo Product` |

### 4.2 `be`: shared code and config

| File | Contents |
|---|---|
| `src/shared/stock/evaluate-line.js` | `evaluateLine({ quantity }, { status, onHand, reserved }, heldByMe = 0)` → `{ state, available, blocksCheckout }`, following the table in 1.3. Pure, tested as a decision table (TEST-1, TEST-3) |
| `src/config/env.js`, `.env.example` | `RESERVATION_HOLD_MINUTES` (default 15), `RESERVATION_SWEEP_MS` (default 60000, `0` in tests and once M7's worker takes over) |
| `src/config/cart.js` | `holdMinutes` and `sweepMs` from `env`, `maxLineQuantity: 99`, `maxLines: 50` |
| `src/middleware/fields.js` | Add `bodyInt(field, { min, max, label, optional })` and `bodyArray(field, { min, max, label })`. Both check the whole value's type first, like the other builders. Wildcard paths such as `items.*.productId` work with them |
| `src/middleware/validate-id-param.js` | Add `uuidParam(name)`: a malformed UUID → `404 NOT_FOUND` before any query |
| `src/middleware/rate-limit.js` | `checkoutLimiter`: per user, 20 checkouts per 15 minutes |
| `src/modules/email/email.templates.js` | `cart-changed`: `{ name, items: [{ name, message }], cartUrl }` (MAIL-6). `name` like every other template |

### 4.3 `be`: reservations module (`src/modules/reservations/`), the PoC

No Express. Every function takes `{ transaction }` where the caller owns one.

| File | Contents |
|---|---|
| `reservations.service.js` | `reserveCart({ userId, items }, { transaction })`: items are `[{ productId, quantity, expectedPriceCents }]`. Locks the products with raw SQL (`ORDER BY id FOR UPDATE`, SEQ-14), runs `evaluateLine()` and the price check on every line, and throws `CHECKOUT_BLOCKED` listing every blocker. Otherwise raises `reserved` per line and inserts the reservation (`expires_at = now() + hold`) and its items with the locked unit prices |
| | `confirmReservation({ userId, reservationId }, { transaction })`: locks the reservation. Missing or someone else's → `404`. Already `confirmed` → returned as is, so a double-clicked "Buy" is safe. `released`, `expired` or past `expires_at` → `409 RESERVATION_CLOSED`. Otherwise lowers `on_hand` and `reserved` (products in id order) and sets `confirmed` |
| | `releaseReservation({ userId, reservationId }, { transaction })`: `pending` → `released`, or `expired` if it's past `expires_at`, returning the stock. Already ended → no change. `confirmed` → `409 RESERVATION_CONFIRMED` |
| | `releaseExpired({ userId, limit } = {})`: claims `pending` holds past `expires_at` with `FOR UPDATE SKIP LOCKED`, releases each in its own transaction, returns the count. Called by the sweep and, with `userId`, by checkout |
| | `releaseForUser(userId, { transaction })`: releases the user's `pending` hold, if any. Used by account deletion |
| | `getPendingHold(userId, { transaction })` (for `heldByMe` and the freeze check) and `getReservation(userId, reservationId)` (reports a `pending` hold past `expires_at` as `expired`) |
| `reservations.sweeper.js` | `startSweeper()` and `stopSweeper()`: an interval with a running flag that calls `releaseExpired()`, like the email outbox poller. `server.js` starts it and stops it on SIGTERM |
| `reservations.errors.js` | `CHECKOUT_BLOCKED`, `RESERVATION_CLOSED`, `RESERVATION_CONFIRMED` |
| `index.js` | The functions above |

### 4.4 `be`: cart module (`src/modules/cart/`)

| File | Contents |
|---|---|
| `cart.service.js` | `getCart(userId)`: lines with products and first image in one query, plus the pending hold. `evaluateLine()` per line, `previousPriceCents`, `canCheckout` (lines exist, none blocks, no live hold). No cart row → an empty cart, nothing created |
| | `addItem(userId, { productId, quantity })`: locks the cart. Live hold → `409 CHECKOUT_IN_PROGRESS`. Missing product → `404`. Discontinued → `409 PRODUCT_UNAVAILABLE`. New total above `available` → `409 INSUFFICIENT_STOCK`, above 99 → `400` on `quantity`. A 51st line → `409 CART_FULL`. Upserts with `last_seen_price = price`, because the customer just saw the price on the product page |
| | `updateItem(userId, productId, { quantity, seenPriceCents })`: locks the cart. Live hold → `409`. Line missing → `404`. An increase is checked like an add. A decrease is always allowed. `seenPriceCents` must equal the current price (else `409 PRICE_CHANGED` with `currentPriceCents`) and becomes `last_seen_price` |
| | `removeItem(userId, productId)`: locks the cart. Live hold → `409`. Deletes the line. Already gone → still `204` |
| | `checkout(userId, items)`: `releaseExpired({ userId })` first. Then in one transaction: lock the cart; a `pending` hold → `409 CHECKOUT_IN_PROGRESS`; submitted products or quantities differ from the cart → `409 CART_CHANGED`; `reserveCart()`; set each line's `last_seen_price` to the price just accepted |
| | `confirm(userId, reservationId)`: locks the cart, `confirmReservation()`, deletes the bought lines (only on the first confirm) |
| | `cancel(userId, reservationId)`: locks the cart, `releaseReservation()` |
| | `notifyDiscontinued(productId, { transaction })`: one `cart-changed` email per owner of a cart that contains the product, through `enqueueEmail`. Called by the catalog only when the status changes from `active` |
| | `deleteForUser(userId, { transaction })`: `releaseForUser()`, then deletes the cart (lines cascade). Called by `deleteAccount` |
| `cart.validators.js` | Add: `productId` (`bodyInt`, 1 or more), `quantity` (1 to 99). Update: `:productId` through `idParam`, at least one of `quantity` and `seenPriceCents`. Checkout: `items` (`bodyArray`, 1 to 50), each with `productId`, `quantity` (1 to 99) and `expectedPriceCents` (0 or more), no `productId` twice |
| `cart.serializer.js` | `toCartView`, `toReservationView`. Ids as numbers, the reservation id as a string, `serverNow` on both |
| `cart.controller.js` | Thin handlers. `Cache-Control: no-store` on every response |
| `cart.routes.js` | `/cart` routes, all behind `requireAuth`. Checkout adds `requireVerifiedEmail` and `checkoutLimiter`. Swagger JSDoc on each |
| `checkout.routes.js` | `/reservations/:id`, `/reservations/:id/confirm`, `/reservations/:id/release`, behind `requireAuth` and `uuidParam("id")` |
| `cart.errors.js` | `CHECKOUT_IN_PROGRESS`, `CART_CHANGED`, `CART_FULL`, `INSUFFICIENT_STOCK`, `PRODUCT_UNAVAILABLE`, `PRICE_CHANGED` |
| `index.js` | `cartRouter`, `reservationsRouter`, `notifyDiscontinued`, `deleteForUser` |

### 4.5 `be`: changes elsewhere

| File | Change |
|---|---|
| `src/app/routes.js` | Mount `/cart` and `/reservations` (the comment for M5 is already there) |
| `src/server.js` | Start and stop the reservations sweeper next to the outbox poller |
| `src/modules/auth/auth.service.js` | `deleteAccount` calls `cart.deleteForUser(userId, { transaction })` |
| Catalog (M2) | Staff writes live under `/staff/products` (`ITEMS_DFA.md`). The status change calls `cart.notifyDiscontinued` in its transaction. A stock update that breaks the `CHECK` → `409 STOCK_BELOW_RESERVED` with the held count. `GET /products/:id/availability` reads Postgres, never Redis |
| `jobs/release-expired-reservations.js` (M7) | Calls `releaseExpired()` every minute in the worker. The API then runs with `RESERVATION_SWEEP_MS=0` |

### 4.6 `fe`

| File | Contents |
|---|---|
| `src/api/cart.ts` | `cartKeys`, `useCart()` (`staleTime: 0`, refetch on focus, only when signed in), `useAddToCart`, `useUpdateCartItem`, `useRemoveCartItem`, `useCheckout`. No optimistic updates: each mutation invalidates the cart on success and on `409` |
| `src/api/reservations.ts` | `useReservation(id)` (`staleTime: 0`), `useConfirmReservation`, `useReleaseReservation` |
| `src/api/products.ts` | `useAvailability(productId)` (`staleTime: 0`) and `useProduct(productId)`, built with the product page (FE-5) |
| `src/shared/cart/cart-line-copy.ts` | All cart wording in one file (guide 7.1): each state's message and actions, checkout reasons, hold messages |
| `src/components/product/product-purchase/` | Product page (FE-5), with the shared `components/add-to-cart-button/`. `QuantityStepper` up to `min(available, 99)` minus what's already in the cart. Signed out → `/login?redirect=…`. `409 INSUFFICIENT_STOCK` or `PRODUCT_UNAVAILABLE` → message under the button and an availability refetch. `CHECKOUT_IN_PROGRESS` → "Finish or cancel your checkout first" with a link |
| `src/components/main-layout/cart-badge/` | Header link with text, "Cart (3)", from `useCart` |
| `src/pages/cart/` | `/cart` through `QueryState`. Empty: "Your cart is empty", with a link to the catalog |
| `src/components/cart/cart-line/` | Image, name, `Money`, price notice with "Got it", state message, `QuantityStepper` (`AVAILABLE` only), "Reduce to N" (`INSUFFICIENT_STOCK`), "Remove". Read-only while a checkout is in progress |
| `src/components/cart/cart-summary/` | Subtotal and the Checkout button, disabled with the reasons listed while `canCheckout` is false. Sends the rendered quantity and price of every line. `CHECKOUT_BLOCKED` → refetch, and an alert naming the products (the refetched lines show each reason). When the reasons include `PRICE_CHANGED`, the alert says so: "Prices changed for: Desk lamp. Check the new prices and click Checkout again." `CART_CHANGED` → refetch, "Your cart changed in another tab. Check it and try again." `CHECKOUT_IN_PROGRESS` → go to that checkout |
| `src/components/cart/checkout-in-progress/` | Banner with `HoldCountdown`, "Continue checkout" and "Cancel checkout" |
| `src/pages/checkout/` | `/checkout/:reservationId`: locked items and total, `HoldCountdown` from `expiresAt` and `serverNow`, "Buy" (no payment form), "Cancel". Expired (status, countdown at 0, or `409 RESERVATION_CLOSED`) → "Your hold expired, so nothing was bought." with "Back to cart". `confirmed` → `/orders/:id` |
| `src/pages/order/` | `/orders/:reservationId`: items, total, `confirmedAt` in local time |
| `src/app/router.tsx` | `/cart`, `/checkout/:reservationId`, `/orders/:reservationId` under `PrivateLayout` (already planned in AUTH_DFA 4.7) |

---

## 5. C4 Diagrams

This is the DFA that introduces the system, so it carries the Context and Container levels. Auth's Component level is in `AUTH_DFA.md`. The cart's components are the two modules in section 4, whose dependency graph is drawn there, so a separate Component diagram would repeat it.

- Context: [`cart-c4-context.puml`](cart-c4-context.puml)
- Container: [`cart-c4-container.puml`](cart-c4-container.puml)

Render them with PlantUML (for example `plantuml -tsvg .docs/cart-c4-*.puml`) and attach the images here before review.

---

## 6. Database Structure

### New

```dbml
Table products {
  id          bigint      [pk, increment, note: 'Created by the catalog in M2, with its descriptive columns']
  price       integer     [not null, note: 'In cents']
  status      varchar(16) [not null, default: 'active']
  on_hand     integer     [not null, default: 0]
  reserved    integer     [not null, default: 0, note: 'Units in pending holds']

  Note: '''
  Only the columns the cart depends on.
  CHECK (price >= 0)
  CHECK (status IN ('active', 'discontinued'))
  CHECK (on_hand >= 0)
  CHECK (reserved >= 0 AND reserved <= on_hand)
  '''
}

Table carts {
  id         bigint      [pk, increment]
  user_id    bigint      [not null, unique, ref: - users.id, note: 'ON DELETE CASCADE. One cart per user']
  created_at timestamptz [not null, default: `now()`]
  updated_at timestamptz [not null, default: `now()`]
}

Table cart_items {
  cart_id         bigint      [not null, ref: > carts.id, note: 'ON DELETE CASCADE']
  product_id      bigint      [not null, ref: > products.id, note: 'ON DELETE RESTRICT']
  quantity        integer     [not null]
  last_seen_price integer     [not null, note: 'In cents. The price the customer last saw']
  created_at      timestamptz [not null, default: `now()`]
  updated_at      timestamptz [not null, default: `now()`]

  indexes {
    (cart_id, product_id) [pk]
    product_id [note: 'Situation 4: carts that contain a product']
  }

  Note: '''
  CHECK (quantity BETWEEN 1 AND 99)
  CHECK (last_seen_price >= 0)
  '''
}

Table reservations {
  id           uuid        [pk, default: `gen_random_uuid()`]
  user_id      bigint      [not null, ref: > users.id, note: 'ON DELETE RESTRICT. Confirmed reservations are the order record']
  status       varchar(16) [not null, default: 'pending']
  expires_at   timestamptz [not null]
  confirmed_at timestamptz
  created_at   timestamptz [not null, default: `now()`]
  updated_at   timestamptz [not null, default: `now()`]

  indexes {
    user_id    [unique, note: "Partial: WHERE status = 'pending'. One hold per customer"]
    expires_at [note: "Partial: WHERE status = 'pending'. The sweep"]
  }

  Note: '''
  CHECK (status IN ('pending', 'confirmed', 'expired', 'released'))
  CHECK ((status = 'confirmed') = (confirmed_at IS NOT NULL))
  '''
}

Table reservation_items {
  reservation_id uuid    [not null, ref: > reservations.id, note: 'ON DELETE CASCADE']
  product_id     bigint  [not null, ref: > products.id, note: 'ON DELETE RESTRICT']
  quantity       integer [not null]
  unit_price     integer [not null, note: 'In cents. Locked at checkout']

  indexes {
    (reservation_id, product_id) [pk]
  }

  Note: '''
  CHECK (quantity >= 1)
  CHECK (unit_price >= 0)
  '''
}
```

- **Price, status and stock share one `products` row**, so one row lock covers everything checkout compares.
- **`reserved` is a counter**, not a sum over `reservation_items`, so availability is one subtraction on a row that's already loaded. Every change to it happens under the row lock, and the `CHECK` stops it from going negative or past `on_hand`.
- **Composite keys on line tables.** A product appears once per cart and once per reservation, and the API addresses lines by product, so a surrogate id would never be used.
- **Prices are integer cents** in `price`, `last_seen_price` and `unit_price`, so no rounding happens anywhere. The API names keep the `Cents` suffix (`priceCents`, `unitPriceCents`) because `fe` has no column note to tell it the unit.
- **Totals aren't stored.** They're computed from the items, so they can't drift from them.
- **`RESTRICT` on products.** Products are discontinued, never deleted, and orders must keep pointing at what was sold.
- **The cart row has no state of its own.** It exists so that every cart write and checkout can lock it, which queues one customer's requests from several tabs.
- Same conventions as auth: `bigint` identity ids, `uuid` for ids that appear in URLs, `varchar` with `CHECK` rather than Postgres `ENUM`, `timestamptz` everywhere.

### Changed

None. `products` is created by the catalog in M2 with the columns above. `users` is unchanged: carts and reservations point at it.

### Removed

None.

---

## 7. API Documentation

Base path `/api/v1`. Same conventions as `AUTH_DFA.md` section 7: JSON in and out, one error shape, and unsafe methods can also return `403 ORIGIN_NOT_ALLOWED`, `415` and `429 RATE_LIMITED`. Every route below needs a session (`401 UNAUTHENTICATED` without one) and answers with `Cache-Control: no-store`.

**Cart object:**

```json
{
  "items": [
    {
      "productId": 42,
      "name": "Desk lamp",
      "imageUrl": "http://localhost:8000/uploads/products/0d6c…e1-thumb.webp",
      "quantity": 3,
      "priceCents": 6000,
      "previousPriceCents": 5000,
      "lineTotalCents": 18000,
      "available": 1,
      "state": "INSUFFICIENT_STOCK"
    }
  ],
  "itemCount": 3,
  "subtotalCents": 18000,
  "canCheckout": false,
  "activeCheckout": null,
  "serverNow": "2026-11-14T10:00:00.000Z"
}
```

`activeCheckout`, while a hold is live: `{ "reservationId": "6f1c…", "expiresAt": "2026-11-14T10:15:00.000Z" }`.

**Reservation object:**

```json
{
  "id": "6f1c2b7e-…",
  "status": "pending",
  "items": [
    { "productId": 42, "name": "Desk lamp", "quantity": 1, "unitPriceCents": 6000, "lineTotalCents": 6000 }
  ],
  "totalCents": 6000,
  "expiresAt": "2026-11-14T10:15:00.000Z",
  "confirmedAt": null,
  "createdAt": "2026-11-14T10:00:00.000Z",
  "serverNow": "2026-11-14T10:00:00.120Z"
}
```

### New

| Method and path | Request | Success | Errors |
|---|---|---|---|
| `GET /cart` | — | `200 { cart }`. An empty cart if the customer has none | — |
| `POST /cart/items` | `{ productId, quantity }`, quantity 1 to 99. Adds to the line if it exists | `204` | `400 VALIDATION_FAILED` (including a total above 99), `404 NOT_FOUND`, `409 PRODUCT_UNAVAILABLE`, `409 INSUFFICIENT_STOCK { available, inCart }`, `409 CART_FULL { maxLines }`, `409 CHECKOUT_IN_PROGRESS { reservationId }` |
| `PATCH /cart/items/:productId` | `{ quantity?, seenPriceCents? }`, at least one | `204` | `400`, `404` (not in the cart), `409 INSUFFICIENT_STOCK` and `409 PRODUCT_UNAVAILABLE` (increases only), `409 PRICE_CHANGED { currentPriceCents }`, `409 CHECKOUT_IN_PROGRESS` |
| `DELETE /cart/items/:productId` | — | `204`, also when the line isn't there | `409 CHECKOUT_IN_PROGRESS` |
| `POST /cart/checkout` | `{ items: [{ productId, quantity, expectedPriceCents }] }`, exactly the lines on screen | `201 { reservation }` | `400`, `403 EMAIL_NOT_VERIFIED`, `409 CART_CHANGED`, `409 CHECKOUT_BLOCKED { items }`, `409 CHECKOUT_IN_PROGRESS { reservationId }` |
| `GET /reservations/:id` | — | `200 { reservation }`. A `pending` hold past `expiresAt` is reported as `expired` | `404` (malformed, missing or someone else's) |
| `POST /reservations/:id/confirm` | — ("Buy". No payment provider, nothing is charged) | `200 { reservation }`, status `confirmed`. Repeating it returns the same | `404`, `409 RESERVATION_CLOSED { status }` |
| `POST /reservations/:id/release` | — | `204`, also when it already ended | `404`, `409 RESERVATION_CONFIRMED` |
| `GET /products/:id/availability` | — (public, no session) | `200 { productId, status, priceCents, available }`, never cached | `404` |

**`409 CHECKOUT_BLOCKED`** lists every line that can't be held, one reason each. Stock and status reasons come before `PRICE_CHANGED`, because they need the customer's action first.

```json
{
  "error": {
    "code": "CHECKOUT_BLOCKED",
    "message": "Some items can't be held. Nothing was reserved.",
    "items": [
      { "productId": 42, "reason": "HELD_BY_OTHERS", "requested": 1, "available": 0 },
      { "productId": 7, "reason": "INSUFFICIENT_STOCK", "requested": 3, "available": 1 },
      { "productId": 9, "reason": "DISCONTINUED" },
      { "productId": 12, "reason": "PRICE_CHANGED", "expectedPriceCents": 6000, "currentPriceCents": 6500 }
    ]
  }
}
```

`reason` values: `INSUFFICIENT_STOCK`, `HELD_BY_OTHERS`, `OUT_OF_STOCK`, `DISCONTINUED`, `PRICE_CHANGED`. The first four are the line states from 1.3, so `fe` uses the same wording for both. `PRICE_CHANGED` carries the price the client sent and the current one, so `fe` can say which prices changed before it reloads the cart. `message` stays generic: the customer's wording comes from `fe`.

**Staff side (catalog, M2):** a stock change below what's held answers `409 STOCK_BELOW_RESERVED { reserved }`.

### Changed

None. The auth endpoints are unchanged. `DELETE /auth/account` now also releases a pending hold and deletes the cart, as AUTH_DFA 3.9 already describes.

### Removed

None.

---

## 8. Test Coverage Requirements

- **100% of the new endpoints are covered**: every status in section 7 has at least one test.
- There's no coverage baseline yet. The coverage thresholds from M3 (COV-5) stand in for it, and the cart must not pull the total below them.
- Tests run against `my_store_test` with real Postgres. A mock or SQLite would prove nothing about row locks. Factories in `test/factories/` add `product`, `cart` and `reservation`.
- The race suite runs with a pool at least as large as its concurrency and must pass 10 runs in a row (CART-11.1).

| Area | Tests | Tags |
|---|---|---|
| `evaluateLine()` | One case per row of the 1.3 table, plus the boundaries: `available` equal to, one below, and zero, with and without other customers' holds; discontinued with stock left; `heldByMe` keeping the customer's own hold from blocking them | `[TEST-1]` `[TEST-3.1]` |
| PoC race suite | The eight tests in guide section 6: last unit between two customers with the exact `409` body; `reserved = 1` and one reservation row afterwards; 50 customers and 10 units give exactly 10 holds; one failing line holds nothing; two carts locking shared products in opposite orders finish without deadlock; price changed → `PRICE_CHANGED`, nothing held; an expired hold can't be bought and its stock returns; a double-clicked checkout makes one hold. Plus the negative control: the same code without `FOR UPDATE` oversells | `[CART-6]` `[CART-11.1]` `[CART-11.2]` `[COV-8]` |
| Situations | One test each, end to end through the API: 1 (line stays at 3, `INSUFFICIENT_STOCK`, checkout refused), 2 (as the race test, plus B's line after A's hold expires), 3 (sees 6000 with 5000 noted, buys at 6000, a later price change doesn't touch the hold), 4 (8 carts → 8 outbox rows, lines `DISCONTINUED`, pending hold still bought), 5 (fake 6 weeks: lines intact, recomputed, nothing released) | `[CART-9.1]` to `[CART-9.5]` |
| Cart endpoints | Every code in section 7. Add merges into the existing line. Increases checked, decreases always allowed. "Got it" with a stale price → `409`. Edits during a live hold → `409`; after it expires → allowed. Another user's cart can't be reached by any route | `[CART-1]` `[CART-2]` `[CART-3]` `[CART-8]` |
| Checkout | `CART_CHANGED` for a missing, extra or different-quantity line. `CHECKOUT_IN_PROGRESS` with the id. A price saved just before the click → `PRICE_CHANGED` with both prices, nothing held. A staff price update racing a checkout on one product: the hold gets the price the customer sent or the checkout gets `PRICE_CHANGED`, never another price. The customer's own expired hold is released first. `EMAIL_NOT_VERIFIED` when the gate is on. Rate limit `429` | `[CART-4]` `[CART-5]` `[CART-7]` |
| Reservations | Confirm twice → same `200`. Confirm after `expires_at` → `409`, even before the sweep. Release is idempotent; release of a confirmed hold → `409`. Another user's id and a malformed id → `404`. "Buy" and the sweep racing on one hold: exactly one wins | `[CART-4]` `[CART-6]` |
| Sweep | Releases only expired `pending` holds, returns their stock, and two sweeps running at once release each hold once (`SKIP LOCKED`) | `[CRON-6]` |
| `GET /cart` query count | Two queries for 1 line and for 20 lines. The N+1 version is written first and fails this test | `[SEQ-8]` `[SEQ-9]` |
| Constraints | A raw `UPDATE` that would make `reserved` exceed `on_hand` fails on the `CHECK`. Staff stock below `reserved` → `409 STOCK_BELOW_RESERVED` | `[SEQ-11]` |
| Account deletion | A pending hold is released, its stock returns, and the cart is gone | `[AUTH]` |
| `fe` (MSW) | Each line state renders its message and actions and blocks checkout. Price notice and "Got it". `CHECKOUT_BLOCKED`, `CART_CHANGED` and `CHECKOUT_IN_PROGRESS` handling. Countdown correct with a browser clock 10 minutes off. Expired hold on the checkout page | `FE-6.1` to `FE-6.6`, `FE-7`, `FE-8` |
| Playwright | Two browser contexts, one last unit: one lands on `/checkout`, the other sees the specific message on its line | `FE-10` |

---

## Decisions that change the guide

These are simplifications. The guide is updated to match.

| Guide said | This DFA | Why |
|---|---|---|
| A conditional `UPDATE` per line, then a re-read to build reasons (5.4) | Lock the product rows in id order, check every line, then increment | One consistent read gives the reason for every line, using the same function as the cart view |
| `409 PRICE_CHANGED` as its own response (5.3, 6, 7.5) | `PRICE_CHANGED` is a reason inside `409 CHECKOUT_BLOCKED` | One code for `fe` to handle |
| `PATCH` and `DELETE /cart/items/:id` (7.3) | `/cart/items/:productId` | No line ids, so no ownership check to forget |
| A mocked payment confirms the hold (5.4, 7.3, F2) | No payment step at all: "Buy" confirms the hold, with no provider and no payment form | Nothing on the card needs payment, and "mock payment" suggested a fake card form to build |
| One pending hold per `cart_id` (5.2) | Per `user_id` | One cart per customer, and ownership checks need the user anyway |
| A job emails the owners of discontinued products (5.3, 8.1) | Queued in the discontinue transaction | The project already queues email in the transaction of the change it reports |
| 90-day archive with a warning email, restorable (5.3, 8.1) | The cart never expires | It holds no stock and there's one per customer, so there's nothing to clean up. The daily job for CRON-7's DST test becomes `auth-cleanup` |

---

## Out of scope

Guest carts and merging them at sign-in, "save for later" and wishlists, coupons, tax and shipping, any payment provider (Stripe or other), charging and refunds, order history and cancellation, back-in-stock and abandoned-cart emails, per-product purchase limits, and bot protection beyond rate limits. Any of these can be added later without changing the hold logic.

---

## Questions for the reviewer

1. A price **drop** between render and click also blocks checkout, so the rule stays "the price you saw is the price you pay". Acceptable, or should decreases go through?
2. The cart is frozen during the 15-minute hold. Acceptable, given the customer can cancel the checkout at any time to edit?
3. `available` shows the exact stock count to every customer. Acceptable for this store?

---

*Sources: [Shopify Engineering, scaling inventory reservations](https://shopify.engineering/scaling-inventory-reservations). Amazon's cart price notice comes from shoppers' reports. Amazon doesn't document its wording.*
