// Shared OpenAPI pieces: schemas, the session cookies and the error responses every
// route can return. Route files reference them with $ref in their @openapi blocks.
const { catalogConfig } = require("../../config/catalog");
const { SORTING_VALUES } = require("../../middleware/fields");
const { ROLES } = require("../../shared/auth/roles");
const { LINE_STATES } = require("../../shared/stock/evaluate-line");

const RESERVATION_STATUSES = ["pending", "confirmed", "expired", "released"];

// An error response whose body is the shared error shape, with one example per code.
function errorResponse(description, examples) {
  return {
    description,
    content: {
      "application/json": {
        schema: { $ref: "#/components/schemas/Error" },
        examples: Object.fromEntries(
          examples.map(([code, message, extra]) => [code, { value: { error: { code, message, ...extra } } }]),
        ),
      },
    },
  };
}

// Same as errorResponse, with the cart's extra fields in the schema.
function cartError(description, examples) {
  const response = errorResponse(description, examples);
  response.content["application/json"].schema = { $ref: "#/components/schemas/CartError" };
  return response;
}

const components = {
  securitySchemes: {
    // Both are httpOnly, SameSite=Strict. Swagger UI on the API's own origin sends them
    // automatically after a successful login or register.
    accessCookie: {
      type: "apiKey",
      in: "cookie",
      name: "my_store_access",
      description: "Short-lived session JWT (15 minutes), set by register, login and refresh.",
    },
    refreshCookie: {
      type: "apiKey",
      in: "cookie",
      name: "my_store_refresh",
      description: "Refresh token (30 days), sent only to /api/v1/auth. Rotated on every refresh.",
    },
  },

  schemas: {
    User: {
      type: "object",
      required: ["id", "email", "name", "role", "emailVerified", "createdAt"],
      properties: {
        id: { type: "integer", example: 42 },
        email: { type: "string", format: "email", example: "ana@example.com" },
        name: { type: "string", example: "Ana" },
        role: { $ref: "#/components/schemas/Role" },
        emailVerified: { type: "boolean", example: false },
        createdAt: { type: "string", format: "date-time" },
      },
    },
    AdminUser: {
      allOf: [
        { $ref: "#/components/schemas/User" },
        {
          type: "object",
          required: ["lastLoginAt"],
          properties: { lastLoginAt: { type: "string", format: "date-time", nullable: true } },
        },
      ],
    },
    Role: { type: "string", enum: ROLES, example: "customer" },
    Health: {
      type: "object",
      required: ["status", "database", "cache", "uptimeSeconds", "serverNow"],
      properties: {
        status: { type: "string", enum: ["ok", "degraded"] },
        database: { type: "string", enum: ["up", "down"] },
        cache: {
          type: "string",
          enum: ["up", "down", "disabled"],
          description: "Redis, the catalog cache (REDIS_DFA). Optional: down never makes /health answer 503",
        },
        uptimeSeconds: { type: "integer", example: 120 },
        serverNow: { type: "string", format: "date-time" },
      },
    },
    UserResponse: {
      type: "object",
      required: ["user"],
      properties: { user: { $ref: "#/components/schemas/User" } },
    },
    MessageResponse: {
      type: "object",
      required: ["message"],
      properties: { message: { type: "string" } },
    },
    Error: {
      type: "object",
      required: ["error"],
      properties: {
        error: {
          type: "object",
          required: ["code", "message"],
          properties: {
            code: { type: "string", example: "VALIDATION_FAILED" },
            message: { type: "string" },
            fields: {
              type: "array",
              description: "Present on validation errors: one entry per invalid field.",
              items: {
                type: "object",
                required: ["field", "message"],
                properties: { field: { type: "string" }, message: { type: "string" } },
              },
            },
            requestId: { type: "string", description: "Present on 500, to find the request in the API log." },
          },
        },
      },
    },
    // Cart (CART_DFA section 7). Prices are integer cents.
    CartLineState: {
      type: "string",
      enum: LINE_STATES,
      description: "Derived on every read. Everything but AVAILABLE blocks checkout.",
      example: "INSUFFICIENT_STOCK",
    },
    CartLine: {
      type: "object",
      required: ["productId", "name", "imageUrl", "quantity", "priceCents", "previousPriceCents", "lineTotalCents", "available", "state"],
      properties: {
        productId: { type: "integer", example: 42 },
        name: { type: "string", example: "Desk lamp" },
        imageUrl: {
          type: "string",
          format: "uri",
          nullable: true,
          description: "The cover picture's 400 px thumbnail, absolute. Null when the product has no picture.",
        },
        quantity: { type: "integer", example: 3 },
        priceCents: { type: "integer", description: "The current price.", example: 6000 },
        previousPriceCents: {
          type: "integer",
          nullable: true,
          description: "The price the customer last saw, when it differs from the current one.",
          example: 5000,
        },
        lineTotalCents: { type: "integer", example: 18000 },
        available: { type: "integer", description: "What this customer can buy now, their own hold included.", example: 1 },
        state: { $ref: "#/components/schemas/CartLineState" },
      },
    },
    Cart: {
      type: "object",
      required: ["items", "itemCount", "subtotalCents", "canCheckout", "activeCheckout", "serverNow"],
      properties: {
        items: { type: "array", items: { $ref: "#/components/schemas/CartLine" } },
        itemCount: { type: "integer", example: 3 },
        subtotalCents: { type: "integer", example: 18000 },
        canCheckout: { type: "boolean", description: "Lines exist, none blocks, and no checkout is in progress." },
        activeCheckout: {
          type: "object",
          nullable: true,
          description: "Set while a hold is live. The cart is read-only until it ends.",
          required: ["reservationId", "expiresAt"],
          properties: {
            reservationId: { type: "string", format: "uuid" },
            expiresAt: { type: "string", format: "date-time" },
          },
        },
        serverNow: { type: "string", format: "date-time", description: "For countdowns: use it, not the browser clock." },
      },
    },
    ReservationItem: {
      type: "object",
      required: ["productId", "name", "quantity", "unitPriceCents", "lineTotalCents"],
      properties: {
        productId: { type: "integer", example: 42 },
        name: { type: "string", example: "Desk lamp" },
        quantity: { type: "integer", example: 1 },
        unitPriceCents: { type: "integer", description: "Locked at checkout.", example: 6000 },
        lineTotalCents: { type: "integer", example: 6000 },
      },
    },
    Reservation: {
      type: "object",
      required: ["id", "status", "items", "totalCents", "expiresAt", "confirmedAt", "createdAt", "serverNow"],
      properties: {
        id: { type: "string", format: "uuid" },
        status: {
          type: "string",
          enum: RESERVATION_STATUSES,
          description: "pending is a live hold. confirmed is an order. A pending hold past expiresAt reads as expired.",
        },
        items: { type: "array", items: { $ref: "#/components/schemas/ReservationItem" } },
        totalCents: { type: "integer", example: 6000 },
        expiresAt: { type: "string", format: "date-time" },
        confirmedAt: { type: "string", format: "date-time", nullable: true },
        createdAt: { type: "string", format: "date-time" },
        serverNow: { type: "string", format: "date-time" },
      },
    },
    CheckoutBlockedItem: {
      type: "object",
      required: ["productId", "reason"],
      description: "requested and available come with stock reasons, the two prices with PRICE_CHANGED.",
      properties: {
        productId: { type: "integer", example: 42 },
        reason: {
          type: "string",
          enum: ["INSUFFICIENT_STOCK", "HELD_BY_OTHERS", "OUT_OF_STOCK", "DISCONTINUED", "PRICE_CHANGED"],
        },
        requested: { type: "integer" },
        available: { type: "integer" },
        expectedPriceCents: { type: "integer" },
        currentPriceCents: { type: "integer" },
      },
    },
    CartError: {
      description: "The shared error shape, plus the details cart conflicts carry.",
      allOf: [
        { $ref: "#/components/schemas/Error" },
        {
          type: "object",
          properties: {
            error: {
              type: "object",
              properties: {
                items: { type: "array", items: { $ref: "#/components/schemas/CheckoutBlockedItem" } },
                reservationId: { type: "string", format: "uuid" },
                available: { type: "integer" },
                inCart: { type: "integer" },
                maxLines: { type: "integer" },
                currentPriceCents: { type: "integer" },
                status: { type: "string", enum: RESERVATION_STATUSES },
              },
            },
          },
        },
      ],
    },

    // Catalog (ITEMS_DFA section 7).
    ProductStatus: { type: "string", enum: catalogConfig.statuses, example: "active" },
    ProductImage: {
      type: "object",
      required: ["url", "thumbUrl", "width", "height"],
      properties: {
        url: { type: "string", format: "uri", description: "WebP, at most 1600 px on the long side." },
        thumbUrl: { type: "string", format: "uri", description: "WebP, at most 400 px on the long side." },
        width: { type: "integer", description: "Of the full-size picture.", example: 1600 },
        height: { type: "integer", example: 1200 },
      },
    },
    Product: {
      type: "object",
      required: ["id", "name", "priceCents", "status", "isTop", "available", "image", "createdAt"],
      properties: {
        id: { type: "integer", example: 42 },
        name: { type: "string", example: "Desk lamp" },
        priceCents: { type: "integer", example: 6000 },
        status: { $ref: "#/components/schemas/ProductStatus" },
        isTop: { type: "boolean", description: 'A top item, shown with a "Top" badge.', example: false },
        available: { type: "integer", description: "on_hand minus units held in checkouts.", example: 1 },
        image: {
          description: "The cover picture, or null.",
          nullable: true,
          allOf: [{ $ref: "#/components/schemas/ProductImage" }],
        },
        createdAt: { type: "string", format: "date-time" },
      },
    },
    ProductDetail: {
      allOf: [
        { $ref: "#/components/schemas/Product" },
        {
          type: "object",
          required: ["description", "images"],
          properties: {
            description: { type: "string", description: "Plain text, may hold line breaks. Empty when none.", example: "Warm light, brass base." },
            images: {
              type: "array",
              description: "Every picture in order. The first is the cover.",
              items: { $ref: "#/components/schemas/ProductImage" },
            },
          },
        },
      ],
    },
    ProductAvailability: {
      type: "object",
      required: ["productId", "status", "priceCents", "available"],
      properties: {
        productId: { type: "integer", example: 42 },
        status: { $ref: "#/components/schemas/ProductStatus" },
        priceCents: { type: "integer", example: 6000 },
        available: { type: "integer", description: "on_hand minus units held in checkouts.", example: 1 },
      },
    },
    StaffProduct: {
      allOf: [
        { $ref: "#/components/schemas/Product" },
        {
          type: "object",
          required: ["description", "onHand", "reserved", "imageCount", "updatedAt"],
          properties: {
            description: { type: "string", example: "Warm light, brass base." },
            onHand: { type: "integer", example: 5 },
            reserved: { type: "integer", description: "Units held in checkouts.", example: 1 },
            imageCount: { type: "integer", example: 2 },
            updatedAt: { type: "string", format: "date-time" },
          },
        },
      ],
    },
    CreatedProduct: {
      allOf: [
        { $ref: "#/components/schemas/StaffProduct" },
        {
          type: "object",
          required: ["images"],
          properties: {
            images: {
              type: "array",
              description: "Every picture in order. The first is the cover.",
              items: {
                allOf: [
                  { $ref: "#/components/schemas/ProductImage" },
                  { type: "object", required: ["id"], properties: { id: { type: "integer" } } },
                ],
              },
            },
          },
        },
      ],
    },
    ProductPage: {
      type: "object",
      required: ["items", "page", "pageSize", "total"],
      properties: {
        items: { type: "array", items: { $ref: "#/components/schemas/Product" } },
        page: { type: "integer" },
        pageSize: { type: "integer" },
        total: { type: "integer" },
      },
    },
    StaffProductPage: {
      type: "object",
      required: ["items", "page", "pageSize", "total"],
      properties: {
        items: { type: "array", items: { $ref: "#/components/schemas/StaffProduct" } },
        page: { type: "integer" },
        pageSize: { type: "integer" },
        total: { type: "integer" },
      },
    },
    CreateProductData: {
      type: "object",
      description: 'The JSON in the "data" part. Other fields (a status, say) are ignored: a new item is always active.',
      required: ["name", "priceCents", "onHand"],
      properties: {
        name: {
          type: "string",
          maxLength: catalogConfig.maxNameLength,
          description: "Unique, ignoring case. No < or >, line breaks or hidden characters.",
          example: "Desk lamp",
        },
        description: {
          type: "string",
          maxLength: catalogConfig.maxDescriptionLength,
          description: "Line breaks allowed. No < or > or hidden characters.",
        },
        priceCents: {
          type: "integer",
          minimum: catalogConfig.minPriceCents,
          maximum: catalogConfig.maxPriceCents,
          example: 6000,
        },
        onHand: { type: "integer", minimum: 0, maximum: catalogConfig.maxOnHand, example: 5 },
      },
    },

    // Request bodies. Limits match middleware/fields.js.
    Email: { type: "string", format: "email", maxLength: 254, example: "ana@example.com" },
    NewPassword: {
      type: "string",
      format: "password",
      minLength: 8,
      maxLength: 128,
      description: "Not trimmed. Can't be the account's email or contain control characters.",
    },
    CurrentPassword: { type: "string", format: "password", maxLength: 1024 },
    Token: { type: "string", maxLength: 64, description: "The token from the email link." },
  },

  // Shared by the public and the staff product lists.
  headers: {
    XCache: {
      description:
        "Whether this answer came from the Redis catalog cache (REDIS_DFA): HIT, MISS (read from Postgres and stored), or BYPASS (Redis unavailable or the cache turned off). `available` is read from Postgres either way.",
      schema: { type: "string", enum: ["HIT", "MISS", "BYPASS"] },
    },
  },
  parameters: {
    ProductStatusFilter: {
      in: "query",
      name: "status",
      schema: { type: "string", enum: catalogConfig.statusFilters },
      description: "Defaults to active on the public list and all on the staff list.",
    },
    CreatedFrom: {
      in: "query",
      name: "createdFrom",
      schema: { type: "string", format: "date-time" },
      description: "Inclusive. Must name its timezone (Z or ±hh:mm). fe sends the instant of a local midnight.",
      example: "2026-10-31T22:00:00.000Z",
    },
    CreatedTo: {
      in: "query",
      name: "createdTo",
      schema: { type: "string", format: "date-time" },
      description: "Exclusive, and after createdFrom. For a whole last day, send the next local midnight.",
    },
    ProductSortingParameter: {
      in: "query",
      name: "sortingParameter",
      schema: {
        type: "string",
        enum: catalogConfig.sortingParameters,
        default: catalogConfig.defaultSorting.sortingParameter,
      },
      description: "What to sort by. Every list sorts with sortingParameter and sortingValue.",
    },
    SortingValue: {
      in: "query",
      name: "sortingValue",
      schema: { type: "string", enum: SORTING_VALUES, default: catalogConfig.defaultSorting.sortingValue },
      description: "The direction, in capitals. Ties are broken by id in the same direction.",
    },
    Page: { in: "query", name: "page", schema: { type: "integer", minimum: 1, maximum: 100000, default: 1 } },
    ProductPageSize: {
      in: "query",
      name: "pageSize",
      schema: {
        type: "integer",
        minimum: 1,
        maximum: catalogConfig.pageSize.max,
        default: catalogConfig.pageSize.fallback,
      },
    },
  },

  responses: {
    ProductRejected: errorResponse("A field or a picture was refused. One message per refused picture.", [
      [
        "VALIDATION_FAILED",
        "Some fields are invalid.",
        {
          fields: [
            { field: "images", message: "poster.heic: use a JPEG, PNG or WebP picture." },
            { field: "priceCents", message: "Enter a price from $0.01 to $100,000.00" },
          ],
        },
      ],
      ["MALFORMED_BODY", "The upload couldn't be read. Try again."],
    ]),
    NameTaken: errorResponse("Names are unique, ignoring case.", [
      [
        "NAME_TAKEN",
        "An item with this name already exists.",
        { fields: [{ field: "name", message: "An item with this name already exists." }] },
      ],
    ]),
    ValidationFailed: errorResponse("The request body or query is invalid.", [
      ["VALIDATION_FAILED", "Some fields are invalid.", { fields: [{ field: "email", message: "Enter a valid email address" }] }],
      ["INVALID_JSON", "The request body isn't valid JSON."],
    ]),
    Unauthenticated: errorResponse("No valid session. fe tries one refresh before treating it as signed out.", [
      ["UNAUTHENTICATED", "Sign in to continue."],
    ]),
    Forbidden: errorResponse("The session's role ranks below the route's minimum.", [
      ["FORBIDDEN", "You don't have access to this."],
    ]),
    NotFound: errorResponse("No such resource, or a malformed id.", [["NOT_FOUND", "Not found."]]),
    OriginNotAllowed: errorResponse("A state-changing request from an origin outside CORS_ORIGINS.", [
      ["ORIGIN_NOT_ALLOWED", "Requests from this origin aren't allowed."],
    ]),
    UnsupportedMediaType: errorResponse("A request body that isn't application/json.", [
      ["UNSUPPORTED_MEDIA_TYPE", "Send the request body as application/json."],
    ]),
    EmailNotVerified: errorResponse("Checkout needs a verified email while REQUIRE_VERIFIED_EMAIL is on.", [
      ["EMAIL_NOT_VERIFIED", "Verify your email to continue."],
    ]),
    CartItemConflict: cartError("The line can't change like that right now.", [
      ["CHECKOUT_IN_PROGRESS", "Finish or cancel your checkout first.", { reservationId: "6f1c2b7e-4a51-4c0e-9d1a-2f7e8c3b5a10" }],
      ["INSUFFICIENT_STOCK", "Only 1 left.", { available: 1, inCart: 1 }],
      ["PRODUCT_UNAVAILABLE", "This product is no longer sold."],
      ["CART_FULL", "Your cart can hold up to 50 different products.", { maxLines: 50 }],
      ["PRICE_CHANGED", "The price changed again. Check the new price.", { currentPriceCents: 6500 }],
    ]),
    CheckoutConflict: cartError("Nothing was held.", [
      [
        "CHECKOUT_BLOCKED",
        "Some items can't be held. Nothing was reserved.",
        {
          items: [
            { productId: 42, reason: "HELD_BY_OTHERS", requested: 1, available: 0 },
            { productId: 7, reason: "INSUFFICIENT_STOCK", requested: 3, available: 1 },
            { productId: 9, reason: "DISCONTINUED" },
            { productId: 12, reason: "PRICE_CHANGED", expectedPriceCents: 6000, currentPriceCents: 6500 },
          ],
        },
      ],
      ["CART_CHANGED", "Your cart changed in another tab. Check it and try again."],
      ["CHECKOUT_IN_PROGRESS", "Finish or cancel your checkout first.", { reservationId: "6f1c2b7e-4a51-4c0e-9d1a-2f7e8c3b5a10" }],
    ]),
    ReservationConflict: cartError("The hold has ended, or is already an order.", [
      ["RESERVATION_CLOSED", "This checkout has ended, so nothing was bought.", { status: "expired" }],
      ["RESERVATION_CONFIRMED", "This order is already confirmed and can't be cancelled."],
    ]),
    RateLimited: {
      ...errorResponse("Too many attempts. Wait for the number of seconds in Retry-After.", [
        ["RATE_LIMITED", "Too many attempts. Try again later."],
      ]),
      headers: { "Retry-After": { schema: { type: "integer" }, description: "Seconds to wait." } },
    },
  },
};

module.exports = { components, errorResponse };
