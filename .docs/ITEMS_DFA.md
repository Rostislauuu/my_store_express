# DFA: Items (create items with pictures, and the Products page)

**Feature:** staff create items, with pictures, on an Items page reached from the profile dropdown. Everyone browses them on the Products page, reached from the header logo, and signed-in users add them to the cart from there
**Template:** [COAX DFA](https://coaxsoft.github.io/coax_dfa)
**Status:** implemented, 2026-11-15, still open for a backend colleague's review (questions at the end). Tests: `be/test/integration/catalog.test.js`, `be/test/unit/images.test.js`
**Guide references:** section 3 (multer), section 7.2 (`react-dropzone`), sections 7.3, 7.6 and 7.7 (pages, freshness, Helmet and `/uploads`), section 8.2 (Redis rule), section 10 rows SET-3, SET-5, EXP-2, EXP-3, EXP-7, EXP-8, SEQ-5 to SEQ-8, SEQ-10, SEQ-18, SEQ-19, SEQ-24, FE-4, FE-9
**Depends on:** `AUTH_DFA.md` stage A (`requireAuth`, `requireRole`, the CSRF layers), `CART_DFA.md` (the `products` table, `POST /cart/items`)

**Words.** "Items" is the label of the staff page and "Products" the label of the customers' page. Code, tables, routes and the API say `product` everywhere, because the cart, the migrations and `productId` already do.

**Scope.** Creating an item (its fields and pictures), the Items page (table, filters, create modal), the Products page (filters, grid, add to cart), and serving pictures. **Editing** an item is the next DFA: price, stock, the status change that CART_DFA 3.7 describes, and adding, removing or reordering pictures. Its routes go under `/staff/products` too.

---

## How the well-known stores do it

Shopify's admin, for example, lists products in a table filtered by status, and the product form takes pictures in the same form as the name and price, so an item never goes live half-made. The storefront shows only products that are on sale. `my_store` follows the same shape, smaller: one status column (`active` or `discontinued`), pictures uploaded with the create request, and a customer page that shows on-sale products by default.

**Left out, on purpose:** a `draft` status (Shopify's default for new products), variants, SKUs, categories and tags, bulk import, and a picture library shared between products. Each adds rules that creating a sellable item doesn't need. `draft` would also need the edit flow to publish it, so it waits for that DFA (question 1).

---

## Decisions at a glance

| Topic | Decision | Rejected alternative, and why |
|---|---|---|
| Who creates items | `staff` and `admin` (`requireRole("staff")`, ranks already include admin) | Admin only: staff exist to run the catalog |
| Where staff routes live | `/api/v1/staff/products`, with `requireAuth`, `requireRole("staff")` and `noStore` on the router | Per-route guards on `/products`: one forgotten guard publishes a write route. A separate path also keeps the public list cacheable (M6) and its shape small |
| Uploading pictures | In the create request: `multipart/form-data` with one `data` part (JSON) and up to 5 `images` parts. One transaction writes the product and its picture rows | Upload first, then reference upload ids: unused uploads need a cleanup job. Create first, then upload: if the second call fails, an item is live without pictures |
| Validating the text fields | The `data` part is JSON, parsed into `req.body`, so the existing `fields.js` builders (`bodyText`, `bodyInt`) apply with real JSON types | Separate multipart text fields: every value arrives as a string, so `bodyInt` would need a string-accepting twin |
| CSRF on the upload route | `requireJsonBody` allows `multipart/form-data` for exactly `POST /api/v1/staff/products`. `SameSite=Strict` and the Origin check still apply, so two of the three layers remain | Base64 inside JSON: 33% bigger bodies, past the 100 kB JSON limit, and multer (EXP-7) unused |
| Processing pictures | Check the magic bytes (JPEG, PNG, WebP only), decode with `sharp`, rotate by EXIF, drop all metadata, re-encode to WebP at 1600 px and a 400 px thumbnail | Storing the file as uploaded: trusts the client's type, keeps GPS data from phone photos, and serves whatever bytes arrived |
| Storage | Local disk under `UPLOADS_DIR`, served by `be` at `/uploads`, behind a small `ImageStore` interface | S3 now: an account and credentials for a local learning project. The interface leaves room for it |
| Picture URLs | Absolute, built from `UPLOADS_PUBLIC_URL` | Relative `/uploads/…`: `fe` runs on another origin, so the browser would ask port 3000 |
| Status of a new item | Always `active` | A `draft` status: nothing could publish it until the edit DFA (question 1) |
| Item names | Unique, ignoring case (`lower(name)`). A clash → `409 NAME_TAKEN` on the name field | Duplicates allowed: two "Desk lamp" lines in a cart with no way to tell them apart. The store has no variants |
| Filters | Status and created date on both pages, from one shared component and the same URL parameters. Plus a sort (SEQ-6) | A filter set per page: two components that drift |
| Sorting | Two parameters, the same on every list, in the API query and the page URL: `sortingParameter` (what to sort by: `createdAt` or `price` here) and `sortingValue` (`ASC` or `DESC`). Default `createdAt` `DESC`, and a missing half takes its own default. Built with `querySorting()` in `middleware/fields.js` | One `sort` value per combination (`price_asc`): a new column means four new names, and each list invents its own |
| Status filter for customers | Defaults to `active`. `discontinued` and `all` can be chosen, and those cards say "No longer sold" | Hiding discontinued items from customers completely: then the filter the request asks for has nothing to show |
| Date filter | `fe` turns local calendar days into UTC instants. The API takes `createdFrom` (inclusive) and `createdTo` (exclusive) | Dates in the API: the server would need the browser's timezone, because "15 Nov" starts at a different instant in every timezone |
| Pagination | Offset (`page`, `pageSize`), newest first with `id` as the tie-break, like `/admin/users` | Keyset pagination: no page numbers to link to, and the store is small |
| Stock on the Products page | `available` is read from Postgres on every list request, also after M6 caches the descriptive part | Stock from the cache: breaks the M6 rule (guide 8.2) |
| Add to cart from the Products page | Quantity 1 through the existing `POST /cart/items`. No optimistic update | A quantity stepper on every card: the product page (FE-5) has one |
| Who created an item | A `product_created` audit event with the actor | A `created_by` column: repeats the audit log for one feature |

---

## 1. Feature Description

### 1.1 Why?

The cart has nothing real to sell: today's products come from a seeder. Staff need to create items with pictures, and customers need to find them and put them in the cart. This is also where the guide's upload, static file and filtered-query requirements land (EXP-7, EXP-8, SEQ-6).

### 1.2 Goal

- Staff and admins open **Items** from the profile dropdown and see every item in a table, filtered by status and created date (FE-9).
- **Create item** opens a modal with name, description, price, stock and up to 5 pictures. The item and its pictures are saved together or not at all (EXP-7).
- Anyone opens **Products** from the header logo and sees on-sale items as a grid, with the same filters (FE-4, SEQ-6).
- A signed-in user adds an item to the cart from its card. The server decides, and the card says why when it refuses.
- An uploaded file is never served as uploaded: only pictures the server decoded and re-encoded reach a browser.

### 1.3 Pages

No design exists (guide 7.1), so these sketches stand in for one. Both pages use shadcn components and the theme tokens, and work at phone width.

**Items** (`/staff/products`, staff and admin; the dropdown entry sits between Account and Users)

```
Items                                                     [ + Create item ]
Status [All ▾]   Date added [1–15 Nov 2026 ×]   Sort [Newest ▾]   Clear filters
┌──────┬──────────────────┬─────────┬───────────────┬─────────────────────┬─────────────┐
│ Pic  │ Name             │ Price   │ Status        │ Stock               │ Added       │
├──────┼──────────────────┼─────────┼───────────────┼─────────────────────┼─────────────┤
│ [▣]  │ Desk lamp        │ $60.00  │ ● Active      │ 1 in stock, 1 held  │ 15 Nov 2026 │
│ [ ]  │ Vintage poster   │ $20.00  │ ○ Discontinued│ 3 in stock          │ 14 Nov 2026 │
└──────┴──────────────────┴─────────┴───────────────┴─────────────────────┴─────────────┘
Showing 1–20 of 34                                              ‹ 1 2 ›
```

**Create item** (modal)

```
Create item                                                   ×
Name          [ Desk lamp                                   ]
Description   [ Warm light, brass base…                     ]
Price         $[ 60.00   ]        Stock [ 5 ]
Pictures      ┌───────────────────────────────────────────┐
              │  Drag pictures here, or click to choose    │
              │  JPEG, PNG or WebP, up to 5 MB, 5 at most  │
              └───────────────────────────────────────────┘
              [img Cover ×] [img ×] [img ×]
                                     [ Cancel ] [ Create item ]
```

**Products** (`/`, public; the header logo links here)

```
Products
Status [On sale ▾]   Date added [Any date]   Sort [Newest ▾]
┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐
│  [img]   │ │  [img]   │ │  [img]   │ │  [img]   │
│ Desk lamp│ │ Notebook │ │ Pencil   │ │ Mug      │
│ $60.00   │ │ $12.00   │ │ $4.50    │ │ $15.00   │
│ Only 1   │ │ In stock │ │ Out of   │ │ In stock │
│ left     │ │          │ │ stock    │ │ 2 in cart│
│[Add to   │ │[Add to   │ │[Out of   │ │[Add to   │
│ cart]    │ │ cart]    │ │ stock]   │ │ cart]    │
└──────────┘ └──────────┘ └──────────┘ └──────────┘
```

One column on phones, two from `sm`, three from `md`, four from `lg`. The table scrolls sideways inside its card at phone width (shadcn's `Table` already wraps itself in an `overflow-x-auto` container).

### 1.4 States

#### Product status (`products.status`, unchanged)

Created as `active`. The only other value is `discontinued`, set by the edit DFA (CART_DFA 3.7). Nothing in this DFA changes a status.

#### What a card shows (Products page)

`available = on_hand - reserved`, read from Postgres on each list request. Checked in order:

| Check | Card says | Add to cart |
|---|---|---|
| `status = 'discontinued'` | "No longer sold" | Disabled, labelled "No longer sold" |
| `available = 0` | "Out of stock" | Disabled, labelled "Out of stock" |
| `available <= 5` | "Only N left" | Enabled |
| Otherwise | "In stock" | Enabled |
| Signed in, and the product is in the cart | Adds "N in your cart" | As above |

The threshold of 5 is a `fe` constant. Every state has words, never a colour alone. The exact count is already visible through `GET /products/:id/availability` (CART_DFA question 3), so the card shows nothing new.

#### Create modal

```mermaid
stateDiagram-v2
    [*] --> Closed
    Closed --> Editing: Create item
    Editing --> Submitting: Create item (client checks pass)
    Submitting --> Closed: 201, toast, lists refetched
    Submitting --> Editing: 400 or 409, errors on the fields
    Submitting --> Editing: network or 500, message above the buttons, values kept
    Editing --> ConfirmDiscard: close with changes
    ConfirmDiscard --> Editing: Keep editing
    ConfirmDiscard --> Closed: Discard
    Editing --> Closed: close without changes
```

While submitting, the modal can't be closed (Escape and the overlay are ignored), the button shows "Uploading 45%" from Axios `onUploadProgress`, then "Saving…" once the upload finishes and the server is processing.

### 1.5 Challenges / Risks

| Risk | Mitigation |
|---|---|
| **A file that isn't a picture**: HTML or SVG with script, a polyglot, a renamed executable | The client's type and file name are ignored. Magic bytes must say JPEG, PNG or WebP, `sharp` must decode it, and only the re-encoded WebP is written. Files are served with `nosniff` from the API origin, never from `fe`'s |
| **Decompression bombs**: a small file that decodes to gigapixels | `sharp`'s `limitInputPixels` at 40 MP, `fileSize` 5 MB in multer |
| **Memory**: multer buffers files in memory (5 × 5 MB per request at most) | Staff only, the role check runs before multer reads the body, a per-user rate limit, and multer's limits stop the stream as soon as one is crossed |
| **Files written, transaction fails** (name taken, database down) | Files are written before the transaction, and the service removes them in its `catch`. A crash between the two leaves files no row points to: harmless, and a sweep can come later |
| **Two staff create the same name at once** | The unique index decides. The second gets `409 NAME_TAKEN` on the name field, and its files are removed |
| **CSRF through a multipart form** on another site | The browser doesn't send the `SameSite=Strict` cookie cross-site, and `requireTrustedOrigin` refuses a foreign `Origin`. Either layer alone stops it. Multipart is allowed on this one route only |
| **Off-by-one days** in the date filter | `fe` computes the instants from local midnights, adding one calendar day (not 24 hours) for the end, so DST days work. The API never sees a date without a timezone |
| **Stale stock on the Products page** | The server decides on add to cart. A refusal shows on the card and refetches the list. The list has a short `staleTime` (about 60 seconds) |
| **Pictures blocked in `fe`** by Helmet's `Cross-Origin-Resource-Policy: same-origin` | `/uploads` answers with `same-site`. `localhost:3000` and `localhost:8000` are the same site, and so are `shop.example.com` and `api.example.com`. Different registrable domains would need `cross-origin` |
| **Pictures lost when the `be` container is rebuilt** | A named compose volume for `UPLOADS_DIR`. `be/uploads/` is in `.gitignore` |
| **The list's count query gets slow** | Indexes on `(status, created_at, id)` and `(created_at, id)`. SEQ-24 measures it with `EXPLAIN ANALYZE` before and after |
| **A page past the end** after filters change | Changing a filter resets the page to 1. A page past the end shows the empty state with "Go to the first page" |

---

## 2. Non-Functional Requirements

| Attribute | Requirement |
|---|---|
| **Reliability** | An item and its pictures are created together or not at all. Names stay unique under concurrent creates (unique index). No picture row points to a missing file |
| **Performance** | Each list request runs two queries whatever the page size: the page with each product's cover picture joined in, and the count. Pictures are served by `express.static` with `Cache-Control: public, max-age=31536000, immutable`, because a file name never changes its content (a new picture gets a new UUID). Thumbnails (400 px, about 20 kB) on the table and cards, the 1600 px picture only on the product page. Target: a list request under 30 ms locally with 1,000 products, measured in M9 |
| **Security** | Staff routes need a session and the `staff` rank, checked before the body is read. Uploads are refused unless they decode as JPEG, PNG or WebP, and are re-encoded without metadata. Multipart is accepted on one route only. Text fields go through `middleware/fields.js` (no `<` `>`, no hidden characters). The public list exposes no `on_hand` or `reserved`, only `available`. Every creation is in the audit log |
| **Scalability** | The API stays stateless apart from the uploads directory, which sits behind `ImageStore`. With more than one API replica, the store moves to shared storage (S3 or a shared volume) without changing callers. The public list is cacheable in M6 (descriptive part only) |
| **Usability** | Filters live in the URL, so a filtered view can be shared and survives a reload. Every list has loading, empty and error states through `QueryState`. Client checks mirror the server's (type, size, count, price format) so most mistakes show before upload, and the server's errors land on the same fields. Works at phone width, and no state is shown by colour alone |
| **Maintainability** | One filter component and one parameter parser serve both pages. Picture processing and storage are framework-free helpers in `shared/images/`, so the edit DFA and the cart reuse them |
| **Observability** | The request log covers each call. Creation logs the product id, the number of pictures and processing time. Failed picture cleanups are logged with the file keys |

**Not affected:** auth, admin users and the reservation logic. The cart's `GET /cart` gains the cover picture in the query it already runs.

---

## 3. Sequence Diagrams

### 3.1 Staff open the Items page

```mermaid
sequenceDiagram
    autonumber
    actor S as Staff
    participant FE as fe
    participant API as be /api/v1/staff/products
    participant DB as PostgreSQL

    S->>FE: Profile dropdown → Items
    FE->>FE: /staff/products. requireAuthLoader, then requireRoleLoader("staff")
    alt role below staff
        FE-->>S: 403 page (RouteErrorPage)
    else staff or admin
        FE->>FE: readProductFilters(URL): status all, no dates, createdAt DESC, page 1
        FE->>API: GET /staff/products?sortingParameter=createdAt&sortingValue=DESC&page=1&pageSize=20
        API->>API: requireAuth, requireRole("staff"), noStore, validate
        API->>DB: SELECT products LEFT JOIN cover picture, ORDER BY created_at DESC, id DESC LIMIT 20
        API->>DB: SELECT count(*) with the same WHERE
        API-->>FE: 200 {items, page, pageSize, total}
        FE-->>S: Table through QueryState
    end
    S->>FE: Status → Discontinued, Date added → "This month" (1–15 Nov)
    FE->>FE: URL ?status=discontinued&from=2026-11-01&to=2026-11-15 (both days in one update, page dropped)
    FE->>FE: from → its local midnight as an instant (2026-10-31T22:00:00.000Z in UTC+2), to → the next day's midnight, exclusive
    FE->>API: GET /staff/products?status=discontinued&createdFrom=2026-10-31T22:00:00.000Z&createdTo=2026-11-15T22:00:00.000Z&…
    API-->>FE: 200. The previous rows stay on screen until it arrives (keepPreviousData)
```

### 3.2 Create an item with pictures

```mermaid
sequenceDiagram
    autonumber
    actor S as Staff
    participant FE as fe (create modal)
    participant API as be
    participant IMG as shared/images
    participant FS as Uploads dir
    participant DB as PostgreSQL

    S->>FE: Fill the form, drop 2 pictures, click "Create item"
    FE->>FE: Yup: name, price "60.00", stock "5", pictures (type, ≤ 5 MB, ≤ 5)
    FE->>API: POST /staff/products (multipart: data = {"name","description","priceCents":6000,"onHand":5}, images × 2)
    Note over FE: Button shows "Uploading 45%", then "Saving…"
    API->>API: requireJsonBody: multipart allowed for this method and path only
    API->>API: requireTrustedOrigin, requireAuth, requireRole("staff"), noStore, catalogWriteLimiter
    API->>API: acceptImages: multer, memory, 5 files of 5 MB, nothing but "data" and "images"
    API->>API: jsonPart("data") → req.body, then validate(createProductRules)
    API->>IMG: prepareImages(files), in upload order
    IMG->>IMG: Magic bytes → sharp decode → rotate → strip metadata → WebP 1600 px and 400 px
    IMG-->>API: [{key, full, thumb, width, height}]
    API->>FS: Write <key>.webp and <key>-thumb.webp per picture
    API->>DB: BEGIN
    API->>DB: INSERT products (status active)
    API->>DB: INSERT product_images (positions 0, 1)
    API->>DB: INSERT audit_events (product_created, actor)
    API->>DB: COMMIT
    API-->>FE: 201 {product}
    FE->>FE: Invalidate ["products"] (Items table and Products page)
    FE-->>S: Modal closes. Toast "Desk lamp created"
```

If the new item doesn't match the current filters (status filter `discontinued`, or a `to` date before today), the toast adds "It's hidden by the current filters" with a "Clear filters" action.

### 3.3 Create refused

```mermaid
sequenceDiagram
    autonumber
    actor S as Staff
    participant FE as fe (create modal)
    participant API as be
    participant FS as Uploads dir
    participant DB as PostgreSQL

    S->>FE: Click "Create item"
    FE->>API: POST /staff/products (multipart)
    alt a customer, or no session
        API-->>FE: 403 FORBIDDEN or 401 (before the body is read)
    else too many files, a file over 5 MB, an unknown part
        API-->>FE: 400 VALIDATION_FAILED {fields: [{field: "images", …}]}
    else data part missing or not a JSON object
        API-->>FE: 400 VALIDATION_FAILED {fields: [{field: "data", …}]}
    else a text field is wrong (name, price, stock)
        API-->>FE: 400 VALIDATION_FAILED {fields: [{field: "priceCents", …}]}
    else a file isn't a JPEG, PNG or WebP, or doesn't decode
        API-->>FE: 400 VALIDATION_FAILED {fields: [{field: "images", message: "poster.heic: use a JPEG, PNG or WebP picture"}]}
        Note over API,FS: Checked before anything is written
    else the name is taken
        API->>FS: Write the processed pictures
        API->>DB: BEGIN, INSERT products → unique violation on lower(name), ROLLBACK
        API->>FS: Remove the pictures just written
        API-->>FE: 409 NAME_TAKEN {fields: [{field: "name", message: "An item with this name already exists"}]}
    end
    FE->>FE: applyServerErrors(error, setError, fields, {priceCents: "price", onHand: "stock"})
    FE-->>S: Each message under its field. Anything else above the buttons. Values and pictures kept
```

### 3.4 Browse the Products page

```mermaid
sequenceDiagram
    autonumber
    actor C as Customer or visitor
    participant FE as fe (/)
    participant API as be /api/v1/products
    participant DB as PostgreSQL

    C->>FE: Click the header logo
    FE->>FE: readProductFilters(URL): status active, createdAt DESC, page 1
    FE->>API: GET /products?status=active&sortingParameter=createdAt&sortingValue=DESC&page=1&pageSize=20 (no session needed)
    API->>DB: SELECT id, name, price, status, on_hand - reserved AS available, created_at, cover picture
    API->>DB: SELECT count(*)
    API-->>FE: 200 {items, page, pageSize, total}
    opt signed in
        FE->>FE: useCart() for "N in your cart" (shared with the header badge)
    end
    FE-->>C: Grid through QueryState
    C->>FE: Status → No longer sold
    FE->>API: GET /products?status=discontinued&…
    API-->>FE: 200. Cards say "No longer sold", Add to cart disabled
```

Since M6 (built 2026-11-28, `REDIS_DFA.md`) the descriptive part of each page comes from Redis, and `available` is still read from Postgres for the ids on the page, in one query by primary key (guide 8.2). The response says which with `X-Cache`.

### 3.5 Add to cart from the Products page

```mermaid
sequenceDiagram
    autonumber
    actor C as Customer
    participant FE as fe (product card)
    participant API as be /api/v1/cart
    participant DB as PostgreSQL

    C->>FE: "Add to cart" on Desk lamp
    alt signed out
        FE-->>C: /login?redirect=/?status=active&page=2 (back to the same filtered page after login)
    else signed in
        FE->>API: POST /cart/items {productId: 42, quantity: 1}
        Note over FE: This card's button is disabled and reads "Adding…"
        API->>DB: CART_DFA 3.1: lock the cart, check status and availability, upsert the line
        alt ok
            API-->>FE: 204
            FE->>FE: Invalidate the cart query (badge and "N in your cart")
            FE-->>C: Toast "Added Desk lamp to your cart"
        else 409 INSUFFICIENT_STOCK {available, inCart}
            FE-->>C: Under the button: "Only 1 left, and it's already in your cart" or "Out of stock". Refetch the list
        else 409 PRODUCT_UNAVAILABLE, or 404
            FE-->>C: "No longer sold". Refetch the list
        else 409 CHECKOUT_IN_PROGRESS {reservationId}
            FE-->>C: "Finish or cancel your checkout first", with a link to /checkout/:id
        else 409 CART_FULL, or 400 above 99 of one item
            FE-->>C: "Your cart is full" or "You can have at most 99 of one item"
        end
    end
```

There's no optimistic update: the server decides, then `fe` refetches (CLAUDE.md). After login the customer clicks again: the add isn't replayed automatically, so nothing lands in a cart without a click.

---

## 4. Actions

Paths are relative to `be/` or `fe/` as labelled. Module dependencies, with no cycles:

```mermaid
flowchart LR
    catalog --> audit
    catalog --> shared_images[shared/images]
    cart --> shared_images
    catalog -. edit DFA .-> cart
```

`catalog` doesn't call `cart` in this DFA. The edit DFA adds `catalog → cart` for `notifyDiscontinued` (CART_DFA 3.7), which is why picture URLs live in `shared/images/` and not in `catalog`: the cart needs them, and `cart → catalog` would close a cycle.

### 4.1 `be`: data layer

| File | Contents |
|---|---|
| `db/migrations/…-add-catalog-columns-to-products.js` | `description varchar(2000) NOT NULL DEFAULT ''`, `UNIQUE INDEX products_name_lower_key ON products (lower(name))`, indexes for the list (section 6). Raw SQL in a transaction. Adding a column with a constant default doesn't rewrite the table (SEQ-19) |
| `db/migrations/…-create-product-images.js` | `product_images` (section 6) |
| `db/seeders/…-catalog-demo.js` | About 24 more products across both statuses, with `created_at` spread over the last 60 days, so filters and pagination can be shown. No pictures: seeders run in one SQL transaction and write no files. Staff add pictures by creating items |
| `src/models/product.js` | Adds `description`. `hasMany ProductImage as images` (ordered by `position`) and `hasOne ProductImage as cover` with the association scope `{ position: 0 }` (SEQ-7). Scope `active` already exists (SEQ-10) |
| `src/models/product-image.js` | `belongsTo Product`. Fields `position`, `storageKey`, `width`, `height`, `bytes` |
| `src/models/index.js` | Registers `ProductImage` |

### 4.2 `be`: shared code, config and middleware

| File | Contents |
|---|---|
| `package.json` | `multer@2`, `sharp`. Both are installed inside the Docker image, so `sharp` gets the binary for the image's platform |
| `src/config/env.js`, `.env.example` | `UPLOADS_DIR` (default `be/uploads`, resolved to an absolute path), `UPLOADS_PUBLIC_URL` (default `http://localhost:8000/uploads`) |
| `src/config/catalog.js` | `maxImages: 5`, `maxImageBytes: 5 MB`, `maxInputPixels: 40_000_000`, `sizes: { full: 1600, thumb: 400 }`, `webpQuality: 82`, `maxPriceCents: 10_000_000`, `maxOnHand: 100_000`, `pageSize: { default: 20, max: 50 }`, `sortingParameters: ["createdAt", "price"]`, `defaultSorting: { sortingParameter: "createdAt", sortingValue: "DESC" }`, `createRateLimit: 30 per 15 minutes` |
| `src/shared/images/detect-image-type.js` | `detectImageType(buffer)` → `"jpeg"`, `"png"`, `"webp"` or `null`, from the first 12 bytes. No dependency |
| `src/shared/images/process-image.js` | `processImage(buffer)`: `sharp(buffer, { limitInputPixels, animated: false })`, `.rotate()`, resize `fit: "inside", withoutEnlargement: true`, `.webp({ quality })`, for both sizes. Metadata is dropped because `withMetadata()` is never called. Throws `ImageError` on anything it can't decode |
| `src/shared/images/image-store.js` | `createLocalImageStore(dir)` → `{ save(key, { full, thumb }), remove(key) }`. Files go to `<dir>/products/<key>.webp` and `<key>-thumb.webp`, written with the `wx` flag so nothing is overwritten. `remove` ignores files already gone |
| `src/shared/images/image-urls.js` | `productImageUrls(storageKey)` → `{ url, thumbUrl }` from `UPLOADS_PUBLIC_URL`. Used by the catalog and cart serializers |
| `src/middleware/require-json-body.js` | `MULTIPART_ROUTES`: exactly `POST /api/v1/staff/products` may send `multipart/form-data`. Everything else is unchanged |
| `src/middleware/multipart.js` | `acceptImages({ field, maxFiles, maxBytes })`: multer with memory storage and limits on files, file size, fields (1), field size (16 kB) and parts. A `MulterError` becomes `400 VALIDATION_FAILED` on `images` (or on `data` for field limits), with a sentence per limit. `jsonPart(name)`: the part must be one string that parses to a plain object, which replaces `req.body`. Otherwise `400` on `data` |
| `src/middleware/fields.js` | `queryDateTime(field, { label })`: one string, ISO 8601 with `Z` or an offset (`isISO8601({ strict: true, strictSeparator: true })` plus a timezone check), turned into a `Date`. `bodyText(…, { multiline: true })`: allows `\n` (after turning `\r\n` into `\n`) and still refuses every other control or invisible character |
| `src/middleware/rate-limit.js` | `catalogWriteLimiter`: per user, from `catalogConfig.createRateLimit` |
| `src/modules/audit/audit.service.js` | Adds `product_created` to `AUDIT_TYPES`. `subjectId` is `null` (the subject isn't a user) and `metadata` is `{ productId, name, imageCount }` |

### 4.3 `be`: catalog module (`src/modules/catalog/`)

| File | Contents |
|---|---|
| `catalog.service.js` | `listProducts({ status, createdFrom, createdTo, sortingParameter, sortingValue, page, pageSize })`: `where` from the filters (`status = 'all'` adds none), `order` = `[[column, sortingValue], ["id", sortingValue]]`, the column looked up in a fixed map (`createdAt`, `price`), so `id` breaks ties in the same direction, `include: cover`, `findAndCountAll`. A `hasOne` include adds no rows, so the count is right without `distinct`. `getProduct(id)` (FE-5): `findByPk` with every picture `ORDER BY position`, one query, any status, else `404`. `getAvailability(id)`: `id`, `status`, `price`, `on_hand`, `reserved` only, from Postgres, else `404` |
| | `createProduct(actor, input, files, req)`: `prepareImages(files)` checks and processes every file and throws one `400` listing every bad file. Then the files are saved, each under a new `randomUUID()`. Then, in one transaction: `Product.create` with `status: 'active'`, `ProductImage.bulkCreate` in upload order, `recordAudit("product_created")`. On any error, removes the saved files (failures are logged, not thrown) and maps the unique violation on `products_name_lower_key` to `NAME_TAKEN`. Returns the product with its images |
| `catalog.validators.js` | `listRules`: `queryEnum("status", ["active", "discontinued", "all"])`, `queryDateTime("createdFrom")`, `queryDateTime("createdTo")` with a check that `createdFrom < createdTo`, `...querySorting(catalogConfig.sortingParameters)` (`sortingParameter` from `["createdAt", "price"]`, `sortingValue` `ASC` or `DESC`; the controller fills `catalogConfig.defaultSorting`), `queryInt("page")`, `queryInt("pageSize")`. Shared by both lists |
| | `createRules`: `bodyText("name", { max: 120 })`, `bodyText("description", { min: 0, max: 2000, optional: true, multiline: true })`, `bodyInt("priceCents", { min: 1, max: 10_000_000 })`, `bodyInt("onHand", { min: 0, max: 100_000 })`. Price starts at 1 cent: a $0 price is almost always a typo, and there are no free items |
| `catalog.serializer.js` | `toPublicProduct` (no `onHand` or `reserved`), `toStaffProduct`, `toProductDetail` (public view plus `description` and `images`, the first also as `image`), `toAvailability` (`{ productId, status, priceCents, available }`), `toProductImage`. Ids as numbers, URLs from `productImageUrls` |
| `catalog.controller.js` | Thin handlers. The list's default status is passed in here: `active` for the public route, `all` for staff. Every list answers `Cache-Control: no-store`: `fe`'s `staleTime` is the cache, and a browser HTTP cache would answer the refetch that follows "Create item" with the old list |
| `catalog.routes.js` | `GET /products`, `GET /products/:id` (FE-5) and `GET /products/:id/availability` (CART_DFA), all public and `no-store`; the two with an id go through `idParam("id")`, so a malformed id is `404` before any query. Swagger JSDoc |
| `catalog-staff.routes.js` | `router.use(requireAuth, requireRole("staff"), noStore)`, then `GET /` (list) and `POST /` with `catalogWriteLimiter`, `acceptImages(...)`, `jsonPart("data")`, `validate(createRules)`. Swagger JSDoc for `multipart/form-data` with `encoding: { data: { contentType: application/json } }`, so "Try it out" works |
| `catalog.errors.js` | `nameTaken()` → `409 NAME_TAKEN` with `fields: [{ field: "name", … }]`, the same shape as `EMAIL_TAKEN` |
| `index.js` | `catalogRouter`, `staffProductsRouter` |

### 4.4 `be`: changes elsewhere

| File | Change |
|---|---|
| `src/app/routes.js` | Mount `/products` and `/staff/products` (replaces the M2 comment) |
| `src/app/create-app.js` | `app.use("/uploads", uploadsStatic)` after `helmet()` and before the CSRF middleware (it only serves `GET`). `express.static(UPLOADS_DIR, { index: false, immutable: true, maxAge: "1y" })` with `Cross-Origin-Resource-Policy: same-site` on that path only (EXP-8, guide 7.7). A miss falls through to the JSON `404` |
| `src/modules/cart/cart.service.js`, `cart.serializer.js` | `GET /cart` includes `cover` in its existing query, and `imageUrl` becomes the cover's `thumbUrl` (or `null`). Still two queries per cart (SEQ-8) |
| `src/modules/docs/docs.components.js` | Schemas `ProductStatus`, `ProductImage`, `Product`, `StaffProduct`, `ProductPage`, `StaffProductPage`, `CreateProductData`, and the `NameTaken` response |
| `openapi.json` | `npm run openapi:export -w be` and commit |
| `docker-compose.yml` | A named `uploads` volume mounted at the `be` container's `UPLOADS_DIR` |
| `.gitignore` | `be/uploads/` |

### 4.5 `fe`

| File | Contents |
|---|---|
| `src/api/products.ts` | `TApiProduct`, `TApiStaffProduct`, `TApiProductImage`, `TProductQuery`. `productKeys = { all: ["products"], list: (q) => ["products", "list", q], staff: (q) => ["products", "staff", q] }`. `useProducts(query)` (`staleTime: 60_000`, `placeholderData: keepPreviousData`), `useStaffProducts(query)` (`staleTime: 0`, `keepPreviousData`), `createProduct(formData, onUploadProgress)` and `useCreateProduct()`, which invalidates `productKeys.all` on success. FE-5: `TApiProductDetail`, `TApiAvailability`, `productKeys.detail(id)` and `availability(id)`, `useProduct(id)` (`staleTime: 60_000`) and `useAvailability(id)` (`staleTime: 0`), neither retrying a `404` (`isNotFoundError`) |
| `src/api/cart.ts` | `cartKeys`, `addCartItem` and `useAddToCart()` (CART_DFA 4.6), invalidating the cart on success and on `409`. `useCart()` arrives with F2. Until then cards skip "N in your cart" |
| `src/api/apply-server-errors.ts` | An optional `fieldMap` argument (`{ priceCents: "price", onHand: "stock" }`), so API names can differ from form names |
| `src/components/product-filters/` | `ProductFilters`: status `Select` (labels from a `statusOptions` prop: "All", "Active", "Discontinued" on Items; "All", "On sale", "No longer sold" on Products), "Date added" as one `DateRangePicker` (`disableFuture`, `PAST_DATE_RANGE_PRESETS`), sort `Select` (one option per `sortingParameter`/`sortingValue` pair, from `PRODUCT_SORT_OPTIONS`), "Clear filters". The picker can't make an end before the start |
| `src/components/date-range-picker/` | `DateRangePicker({ id, labelId, value, onChange, placeholder, disableFuture, presets })`: a button styled like `SelectTrigger` that reads "12–19 Nov 2026" (`Intl.DateTimeFormat#formatRange`, or "From …"/"Until …" for an open end), with a "Clear dates" ×. It opens a `Popover` with quick ranges (Today, Last 7 days, Last 30 days, This month, Last month, This year) and react-datepicker's inline calendar (`selectsRange`, `swapRange`; two months from `md`, one on phones; the week starts on the locale's first day). Picking the last day or a quick range applies and closes; Escape or a click outside drops a half-picked range. Drawn by the `.react-datepicker` rules in `index.css` with the theme tokens; the library's stylesheet isn't imported |
| `src/components/product-filters/product-filters.params.ts` | `readProductFilters(params, { defaultStatus })` (unknown values fall back, like `readUsersFilters`; a hand-edited reversed range is swapped), `writeProductFilters(params, changes, { defaultStatus })` (several keys in one URL update, so a range sets `from` and `to` together and the two sorting halves are written together or not at all; any change other than `page` resets it to 1), `parseLocalDay`/`formatLocalDay` (date-fns `yyyy-MM-dd`; impossible days such as 2026-02-31 are refused), `toProductQuery(filters)`: `from` → its local midnight `.toISOString()`, `to` → `addDays(to, 1)` (exclusive, one calendar day later, DST-safe) |
| `src/api/sorting.ts` | `SORTING_VALUES` (`ASC`, `DESC`), `TSorting<P> = { sortingParameter: P; sortingValue }`: the sorting shape every list's query uses. `TProductQuery` is `TSorting<"createdAt" | "price">` plus the filters |
| `src/shared/sorting/` | The page URL's side of the same convention: `readSorting(params, parameters, fallback)` (an unknown or missing half falls back on its own, as the API does), `writeSorting(params, sorting, fallback)` (both halves, or neither for the default), `isSameSorting`, `sortingKey` (`"price:ASC"`, a `Select` value) |
| `src/components/list-pagination/` | `UsersPagination` moved here as `ListPagination` (its props are already generic) and used by both pages and `/admin/users` |
| `src/components/product-image/` | `ProductImage({ image, size, alt })`: `thumbUrl` or `url`, `loading="lazy"`, `width` and `height` set to avoid layout shift, `object-cover` in a square box. No picture → a muted box with an icon and "No picture" for screen readers |
| `src/pages/staff-products/` | `StaffProductsPage`: heading "Items", "Create item" button, filters, table, pagination, all through `QueryState`. Empty: "No items yet" with "Create item". Filtered empty: "No items match these filters" with "Clear filters" |
| `src/components/staff-products/products-table/` | Columns: picture, name, price (`Money`), status (`Badge` with text), stock ("12 in stock, 2 held"), added (local date) |
| `src/components/staff-products/create-product-dialog/` | `Dialog` with the form. Blocks closing while submitting. Closing with changes asks through `AlertDialog`: "Discard this item?" |
| `src/components/staff-products/product-add-edit-form/` | Built with the `form-create-refactor` skill: `.schema.ts` (`name`, `description`, `price` as text matching `^\d{1,6}(\.\d{1,2})?$`, `stock` as text matching `^\d+$` up to 100,000, `images: File[]` with type, size and count tests), `.configs.ts` (sections Details, Price and stock, Pictures), `use-product-add-edit-form.ts` (`toRequestBody` builds `FormData`: `data` as JSON, then each picture as `images`), `components/product-details/`, `components/product-pricing/`, `components/product-pictures/`. Named add-edit so the edit DFA reuses it |
| `src/components/staff-products/product-add-edit-form/components/product-pictures/` | `ImageDropzone` with `accept` set to `image/jpeg`, `image/png` and `image/webp`, `maxFiles` from what's left, `maxSize` 5 MB. Previews from `URL.createObjectURL`, revoked on remove and unmount. A remove button per picture, and the first is labelled "Cover" |
| `src/components/image-dropzone/` | Takes an `accept` prop (it accepts any `image/*` today) |
| `src/pages/catalog/` | `CatalogPage` replaces the placeholder: heading "Products", filters (default status `active`), `ProductGrid`, pagination, through `QueryState`. Empty and filtered-empty as on Items |
| `src/components/catalog/product-grid/`, `product-card/` | The grid and the card from 1.3. The card shows the stock message from 1.4 (`StockStatus`) and "N in your cart" when signed in. Its name links to `/products/:id` (the picture is the same link, out of the tab order), passing the list's path and query as `state.backTo` |
| `src/components/add-to-cart-button/` | Shared by the card and the product page (moved from `components/catalog/`). Signed out → `navigate("/login?redirect=" + current path and query)`. Otherwise `useAddToCart` with `quantity` (1 from a card, the stepper's value on the product page), pending state on this card only, and the messages from 3.5 under the button (`role="status"`). Disabled for `discontinued` and `available = 0` |
| `src/components/stock-status/` | `StockStatus`: the stock line from 1.4 with its icon, on cards and the product page |
| `src/pages/product/` | `ProductPage`, `/products/:productId`, public (FE-5). An id that isn't digits, or a `404`, shows "Product not found" with a link back. "Back to products" goes to `state.backTo` (through `safeRedirect`) or `/`. Status, price and `available` come from `useAvailability` once it answers, the rest from `useProduct` |
| `src/components/product/product-details/` | Two columns from `md`, one on phones, pictures first: gallery; name, live price, `StockStatus`, "N in your cart", `ProductPurchase`, the description (plain text, `whitespace-pre-line`) and the date added. `ProductDetailsSkeleton` for loading |
| `src/components/top-badge/` | Added 2026-11-22. `TopBadge`: a filled star and the word "Top" in a peach (`accent`) badge, so it never relies on the star or the colour alone. Shown when `isTop` is true: on the product card's picture, next to the name on the product page, and under the name on the staff Items table |
| `src/components/product/product-gallery/` | The chosen picture at full size (`url`, `object-contain`, whole rather than cropped), and thumbnail buttons (`aria-pressed`, a frame on the chosen one) when there are two or more. No pictures → `ProductImage`'s placeholder |
| `src/components/product/product-purchase/` | `QuantityStepper` (1 to `min(available, 99) - inCart`) and `AddToCartButton` with that quantity, reset to 1 after an add. When the cart already holds all that's left (or 99), says so with a "View cart" link instead |
| `src/shared/cart/add-to-cart-copy.ts` | The add-to-cart wording, next to the cart line copy (guide 7.1) |
| `src/shared/products/product-copy.ts` | Stock and status labels, the sort options (`PRODUCT_SORT_OPTIONS`: Newest first `createdAt DESC`, Oldest first `createdAt ASC`, Price: low to high `price ASC`, Price: high to low `price DESC`) shared by both pages, and the low-stock threshold |
| `src/components/product-filters/use-product-filters.ts` | The filters from the URL, the API query they make, and the change, clear and page-link handlers both pages use |
| `src/components/product-list-empty/` | The three empty cases of a list: a page past the end, filters that match nothing, nothing at all |
| `src/components/cart/cart-line/` | Shows the line's picture through `ProductImage` |
| `src/shared/money/parse-price.ts` | `parsePriceToCents("60.5")` → `6050` by splitting on the dot, never through floating point |
| `src/components/main-layout/account-menu/` | "Items" with `PackageIcon`, linking to `/staff/products`, for `ROLE_RANK[user.role] >= ROLE_RANK.staff`, between Account and Users |
| `src/app/router.tsx` | `/staff/products` under `PrivateLayout`, in a child route with `requireRoleLoader("staff")`, next to the admin group |
| `src/components/ui/textarea/` | `npx shadcn@latest add textarea`, moved into its folder (CLAUDE.md) |

---

## 5. C4 Diagrams

- **Container:** one new store. Pictures live in an uploads volume that `be` writes and serves. [`cart-c4-container.puml`](cart-c4-container.puml) is updated rather than copied, because it's the one picture of the whole system.
- **Component:** [`items-c4-component.puml`](items-c4-component.puml), the upload path through `be`, which is new and has an order that matters (guards before multer, processing before the transaction).
- **Context:** unchanged, so skipped. No new person or external system: staff were already in it.

Render them with PlantUML (for example `plantuml -tsvg .docs/*.puml`) and attach the images here before review.

---

## 6. Database Structure

### New

```dbml
Table product_images {
  id          bigint      [pk, increment]
  product_id  bigint      [not null, ref: > products.id, note: 'ON DELETE CASCADE. Products are never deleted, but if one is, its pictures go too']
  position    smallint    [not null, note: '0 is the cover']
  storage_key uuid        [not null, unique, note: 'File names: <key>.webp and <key>-thumb.webp']
  width       integer     [not null, note: 'Of the 1600 px variant']
  height      integer     [not null]
  bytes       integer     [not null, note: 'Of the 1600 px variant']
  created_at  timestamptz [not null, default: `now()`]

  indexes {
    (product_id, position) [unique, note: 'One picture per slot. Also serves "the cover of these products"']
  }

  Note: '''
  CHECK (position BETWEEN 0 AND 4)
  CHECK (width > 0 AND height > 0 AND bytes > 0)
  '''
}
```

- **A table, not a column**, because an item has up to 5 pictures in order. `(product_id, position)` makes "the cover" one indexed lookup, and the `hasOne` association with `position = 0` joins it into the list without multiplying rows.
- **`storage_key` is a UUID, not the product id or a counter.** URLs can't be guessed or enumerated, and a replaced picture gets a new URL, which is what makes the year-long `immutable` cache safe.
- **No URL is stored.** It's built from `UPLOADS_PUBLIC_URL` when serialized, so moving to S3 or a CDN changes one setting, not every row.
- **The client's file name and type aren't stored.** Nothing reads them, and a file name can carry personal data.

### Changed

```dbml
Table products {
  description varchar(2000) [not null, default: '', note: 'New. Plain text, line breaks allowed']
  is_top boolean [not null, default: false, note: 'Added 2026-11-22. A top item, shown with a "Top" badge']

  indexes {
    `lower(name)` [unique, name: 'products_name_lower_key', note: 'New. One item per name, ignoring case']
    (status, created_at, id) [name: 'products_status_created_at_idx', note: 'New. created_at DESC, id DESC. Public list (status always set) and staff list with a status filter']
    (created_at, id) [name: 'products_created_at_idx', note: 'New. created_at DESC, id DESC. Staff list with "all" statuses']
  }
}
```

`is_top` came later, in its own migration (`…-add-is-top-to-products.js`). Every existing row gets `false` from the default, then one `UPDATE` marks "Ros test item" as the first top item (matched on `lower(name)`, so it uses the unique index; a database without that item updates nothing). Since 2026-11-24 it's set by the worker's `pick-top-item` job, daily at 00:00 Kyiv time, and `products_one_top_idx` (a partial unique index) allows at most one top item (`CRON_DFA.md`). There's still no API to change it.

The other columns, and every `CHECK` from CART_DFA section 6, are unchanged. The unique index would fail on existing duplicate names: the demo seeder has none, and `npm run db:reset` rebuilds a local database.

### Removed

None.

---

## 7. API Documentation

Base path `/api/v1`. Same conventions as `AUTH_DFA.md` section 7: one error shape, and unsafe methods can also return `403 ORIGIN_NOT_ALLOWED`, `415` and `429 RATE_LIMITED`. Staff routes need a session (`401 UNAUTHENTICATED`) and the `staff` rank (`403 FORBIDDEN`), and answer with `Cache-Control: no-store`.

**Public product:**

```json
{
  "id": 42,
  "name": "Desk lamp",
  "priceCents": 6000,
  "status": "active",
  "isTop": false,
  "available": 1,
  "image": {
    "url": "http://localhost:8000/uploads/products/0d6c…e1.webp",
    "thumbUrl": "http://localhost:8000/uploads/products/0d6c…e1-thumb.webp",
    "width": 1600,
    "height": 1200
  },
  "createdAt": "2026-11-15T09:30:00.000Z"
}
```

`image` is the cover, or `null`. `isTop` marks a top item, which `fe` shows with a star and the word "Top" (never the star alone). No `onHand` or `reserved`.

**Staff product:** the public fields plus `description`, `onHand`, `reserved`, `imageCount` and `updatedAt`. The list carries the cover in `image`. The create response carries every picture in `images` (in order, each with its `id`).

**List page:** `{ "items": [...], "page": 1, "pageSize": 20, "total": 34 }`, like `/admin/users`.

### New

| Method and path | Request | Success | Errors |
|---|---|---|---|
| `GET /products` | Query: `status` (`active` default, `discontinued`, `all`), `createdFrom`, `createdTo` (ISO 8601 with a timezone; from inclusive, to exclusive), `sortingParameter` (`createdAt` default, `price`), `sortingValue` (`DESC` default, `ASC`; capitals only), `page` (1 to 100,000), `pageSize` (1 to 50, default 20). No session needed | `200 { items, page, pageSize, total }` of public products. `Cache-Control: no-store` | `400 VALIDATION_FAILED` (including `createdFrom` not before `createdTo`, or a parameter given twice) |
| `GET /staff/products` | The same query, with `status` defaulting to `all` | `200 { items, page, pageSize, total }` of staff products | `400`, `401`, `403` |
| `GET /products/:id` | — (public, no session) | `200 { product }`: the public product plus `description` and `images` (every picture in order; the first is the cover, also in `image`). Any status. `Cache-Control: no-store` | `404 NOT_FOUND` (no such product, or an id that isn't a positive bigint) |
| `GET /products/:id/availability` | — (public, no session) | `200 { productId, status, priceCents, available }` from Postgres, never cached (CART_DFA) | `404 NOT_FOUND` |
| `POST /staff/products` | `multipart/form-data`: one `data` part, JSON `{ name, description?, priceCents, onHand }`; 0 to 5 `images` parts, each a JPEG, PNG or WebP of at most 5 MB. Picture order is the order of the parts, and the first is the cover | `201 { product }` (staff product with `images`). Status is `active` | `400 VALIDATION_FAILED` on `data`, `name`, `description`, `priceCents`, `onHand` or `images`, `401`, `403`, `409 NAME_TAKEN`, `415` (any other content type), `429` |
| `GET /uploads/products/:file` | — (static, outside `/api/v1`) | `200 image/webp`, `Cache-Control: public, max-age=31536000, immutable`, `Cross-Origin-Resource-Policy: same-site` | `404` |

**A refused picture** says which file and why, one message per file, joined on the `images` field:

```json
{
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Some fields are invalid.",
    "fields": [
      { "field": "images", "message": "poster.heic: use a JPEG, PNG or WebP picture." },
      { "field": "images", "message": "scan.png: this picture is too large to process (over 40 megapixels)." }
    ]
  }
}
```

The file name in the message comes from the upload and is shown by React, which escapes it. It's cut to 80 characters and never logged or stored.

**A taken name:**

```json
{
  "error": {
    "code": "NAME_TAKEN",
    "message": "An item with this name already exists.",
    "fields": [{ "field": "name", "message": "An item with this name already exists." }]
  }
}
```

### Changed

- `GET /cart`: each line's `imageUrl` is now the cover's thumbnail URL (absolute) instead of always `null`. The CART_DFA example used a relative path, and absolute is what `fe` needs from another origin.
- `GET /products`, `GET /products/:id` and `GET /staff/products` (2026-11-22): every product carries `isTop` (boolean). Added after this DFA was built, with the `is_top` column in section 6.

### Removed

None.

---

## 8. Test Coverage Requirements

- **100% of the new endpoints are covered**: every status in section 7 has at least one test.
- There's no coverage baseline yet. The coverage thresholds from M3 (COV-5) stand in for it.
- Tests run against `my_store_test` with real Postgres. `UPLOADS_DIR` points at a temporary directory per run, removed afterwards. Test pictures are generated with `sharp` in the factory, so no binary fixtures are committed except the deliberately bad ones (an SVG, a PNG header followed by HTML, a 1×50,000 px PNG).

| Area | Tests | Tags |
|---|---|---|
| `detectImageType` | JPEG, PNG, WebP detected. GIF, SVG, HEIC, PDF, an empty buffer, and a truncated header → `null` | `[TEST-3]` |
| `processImage` | Output is WebP at most 1600 px and 400 px on the long side. A small picture isn't enlarged. EXIF orientation is applied, then removed: the output has no EXIF or GPS. A picture over 40 MP throws `ImageError` | `[TEST-3]` `[EXP-7]` |
| `POST /staff/products` | Creates the product, its picture rows in order, the files on disk, and one `product_created` audit row. With no pictures. Every field error. `data` missing, not JSON, or a JSON array. Six files, a 6 MB file, a part named `photo`. A disguised file and an SVG → `400` with nothing written. Name taken, also in a different case → `409`, and the files written for it are gone. A customer → `403` before the body is read (a stub on `processImage` is never called, and no file is written). `text/plain` → `415`. A foreign `Origin` → `403`. Two creates with one name at once → one `201`, one `409` | `[EXP-3]` `[EXP-7]` `[SEQ-5]` |
| Transaction failure | The audit insert stubbed to throw → no product, no picture rows, no files | `[SEQ-20]` |
| `require-json-body` | Multipart passes on `POST /api/v1/staff/products` only: refused on another path, and on `PATCH` to the same path | `[EXP-6]` |
| `GET /products` | Defaults to `active`. Each status and `all`. `createdFrom` inclusive and `createdTo` exclusive at the exact millisecond. A date without a timezone, `createdFrom` not before `createdTo`, `?status=a&status=b` → `400`. Each `sortingParameter` in each `sortingValue`, with ties broken by `id` in the same direction; a missing half takes its default; `sortingParameter=name`, `sortingValue=desc` → `400`. `available = on_hand - reserved`. No `onHand` or `reserved` in the body. Page past the end → empty `items` and the real `total` | `[SEQ-6]` `[SEQ-10]` |
| `GET /staff/products` | Defaults to `all`, carries `onHand` and `reserved`, needs the staff rank | `[EXP-1]` |
| `GET /products/:id` | Description and pictures in `position` order whatever order they were stored in; `image` is the first; no `onHand`, `reserved` or `imageCount`. A discontinued product and one without pictures open. Missing, `0`, `abc`, `1.5`, `-1` and an id past bigint → `404` | `[FE-5]` |
| `GET /products/:id/availability` | Live: a change to `reserved`, `price` or `status` shows on the next read. `no-store`. Missing or malformed id → `404` | `[FE-5]` |
| Query count | Two queries for the list whatever the page size, cover included | `[SEQ-8]` `[SEQ-9]` |
| `/uploads` | Serves a created picture with the cache and `same-site` headers. A missing file → `404`. A path with `..` or a dotfile never serves anything outside the folder | `[EXP-8]` |
| Cart | `GET /cart` returns the cover's thumbnail URL, and still runs two queries | `[SEQ-8]` |
| `fe` (MSW) | `toProductQuery` across a DST change (the end of the "to" day is a calendar day later, not 24 hours). Filters read from and written to the URL, page reset on change. The create form: client checks, server errors on the right fields through `fieldMap`, the discard prompt, no closing while submitting. A card per state in 1.4. Add to cart: signed out → login with the redirect, each `409` message | FE-4, FE-9 |

---

## Decisions that change other documents

These are updated to match.

| Document said | This DFA | Why |
|---|---|---|
| Guide 7.3: `/staff/products` page for "edit price and stock, discontinue, upload images" | Split: creation and pictures here, editing in the next DFA. The page is labelled "Items" | The request covers creation first |
| Guide 7.3: `/` catalog with "filter, sort, pagination" | Filters are status and created date, plus sort | The filters this request asks for |
| Guide SEQ-6: `GET /products?status=&minPrice=&sort=&page=` | `status`, `createdFrom`, `createdTo`, `sortingParameter`, `sortingValue`, `page`, `pageSize` | The same requirement, with the requested filters and the site's sorting convention |
| AUTH_DFA, CSRF decision and `require-json-body.js`: bodies must be JSON | Except `multipart/form-data` on `POST /api/v1/staff/products` | Multer (EXP-7) needs multipart. The other two layers still apply |
| CART_DFA 3.7 and 4.5: staff write to `PATCH /products/:id` | `PATCH /staff/products/:id` (in the edit DFA) | Every staff route sits under one guarded router |
| CART_DFA 7: `imageUrl` example is relative | Absolute | `fe` is on another origin |

---

## Out of scope

Editing items (price, stock, status, pictures), a `draft` status, deleting items (they're discontinued, never deleted), search by name, variants, SKUs, categories, bulk import, cropping or reordering pictures in the browser, alt text per picture (the item name is used), S3 or a CDN, a sweep for orphaned picture files, and virus scanning (re-encoding already means no uploaded bytes are served).

---

## Questions for the reviewer

1. New items go live at once. Should the edit DFA add a `draft` status, so staff can check an item before customers see it?
2. Names are unique, ignoring case. Acceptable, given the store has no variants?
3. Customers can switch the Products page to "No longer sold". Useful, or should discontinued items only be reachable from carts and old links?
