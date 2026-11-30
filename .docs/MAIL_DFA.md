# DFA: Email through Mailjet (API, SMTP, templates, webhooks)

**Feature:** the store's queued emails (welcome, account notices, "your cart changed") are delivered by Mailjet instead of being printed to the log. Mailjet's delivery events (sent, bounced, blocked, marked as spam) come back to the store through a webhook and are recorded against the email they belong to
**Template:** [COAX DFA](https://coaxsoft.github.io/coax_dfa)
**Status:** approved 2026-11-28. Built: the Mailjet API transport, `npm run email:test` and their Nock tests (`test/integration/mailjet.test.js`); the first real email sent (MAIL-3); the two templates, created in Mailjet from the copies in `mailjet-templates/` (checked by `test/unit/mailjet-templates.test.js`) and received on 2026-11-30 (MAIL-4, MAIL-6). Not built: SMTP, the webhook
**Guide references:** section 3 (email stack), section 10.9 (MAIL-1 to MAIL-9), TEST-9 (Nock), EXP-2 (a route with its own body parser before `express.json()`), section 11 (risks)
**Depends on:** `AUTH_DFA.md` 4.6 (the email module: `enqueueEmail`, the outbox, the `EmailTransport` contract), `CART_DFA.md` (`cart-changed`, queued by `notifyDiscontinued`), `CRON_DFA.md` (`flush-email-outbox`, `auth-cleanup`)

**Scope.** A Mailjet transport (Send API v3.1, official SDK), an SMTP transport (Mailjet's relay, or a local inbox), two emails sent as Mailjet templates with placeholders, a test-email command, a webhook that stores delivery events, Nock tests, and the account tasks the card asks for (API key, 2FA, domain authentication). **Not here:** marketing email, contact lists, unsubscribe pages, suppressing addresses that bounced (noted as a follow-up), and moving the outbox poll into the worker (CRON_DFA).

---

## Why Mailjet (decided 2026-11-28)

The card allows SendGrid or Mailjet. SendGrid has had no permanent free plan since March 2025: new accounts get a 60-day trial at 100 emails a day, so real email would stop before a later PDP review unless paid for. Mailjet's free plan is permanent (6,000 emails a month, 200 a day) and includes the Send API, the SMTP relay, templates and event webhooks.

What that costs, and how this design answers it:

| Mailjet's gap | Answer here |
|---|---|
| **Webhooks aren't signed.** The only built-in check is a username and password in the webhook URL (HTTP Basic). Nothing proves the body came from Mailjet, and nothing stops a replay | Long random credentials compared in constant time, HTTPS only (through the tunnel), a strict event shape, events accepted only for message ids the store sent, duplicates dropped, and an event can only ever change an email's delivery status (1.5). The gap against a signed webhook is recorded as a known limitation, and it's a point to explain at review |
| **API keys have no scopes.** A key can do anything the account can, not only send (MAIL-1 asks for a sending key) | The key and secret live only in `.env` (never in compose defaults, logs or evidence; the logger redacts them and the Basic Authorization header the SDK builds from them, `test/unit/logger.test.js`), and no evidence shows them: MAIL-1 is proven by the emails the key sent. Rotating them is one step in the Mailjet dashboard |
| **No single id per event** (SendGrid has `sg_event_id`) | Duplicates are dropped on `(provider, message id, event, time)`, a unique index (section 6) |
| **The card's MAIL-8 says "your SendGrid account"** | 2FA on the Mailjet account, which supports it (an authenticator app with recovery keys, Account Settings → Two-factor authentication). Confirm this reading with the PDP mentor |

---

## Decisions at a glance

| Topic | Decision | Rejected alternative, and why |
|---|---|---|
| Provider | Mailjet, free plan | SendGrid: the 60-day trial (above) |
| API transport | `transports/mailjet.transport.js`, using `node-mailjet` and the Send API v3.1. `EMAIL_TRANSPORT=mailjet` | Calling the REST API with `fetch`: MAIL-2 asks for the SDK |
| SMTP transport | `transports/smtp.transport.js`, Nodemailer with one `SMTP_URL`. `EMAIL_TRANSPORT=smtp`. The same transport sends through Mailjet's relay (`smtp://KEY:SECRET@in-v3.mailjet.com:587`) or to a local inbox | A Mailjet-only SMTP file: one URL covers both, and the code doesn't care which server it is |
| Local inbox | Mailpit in compose, behind a `mail` profile (SMTP on 1025, web inbox on 8025), for working on emails without using the daily quota | Sending real email during development: 200 a day, and a typo in an address bounces for real |
| Which emails use Mailjet templates | `welcome` (MAIL-4) and `cart-changed` (MAIL-6), each mapped to a Mailjet template id by an environment variable. Every other email (verify, reset, change email, notices) stays rendered by `email.templates.js` | All emails as Mailjet templates: the one-time links would sit in Mailjet's template variables, and every wording change would need the dashboard. None: MAIL-6 asks for a provider template with placeholders |
| A template id that isn't set | The transport sends the locally rendered subject, text and HTML instead, so a missing variable never stops an email | Failing the send: an unset variable would lose the welcome email |
| Matching events to emails | Every message carries `CustomID = outboxId`. The send response's `MessageUUID` is stored in `email_outbox.provider_message_id` (that column already exists); events carry the same value as `Message_GUID` | The numeric `MessageID` (found while building): Mailjet's ids are near 2^58, past what a JavaScript number holds exactly, so `JSON.parse` rounds them and they'd never match. Matching by recipient and time: ambiguous |
| Errors | `400` (bad address, bad payload) → `error.permanent = true`, so the outbox marks the row `failed` at once. `401`/`403` (wrong keys) → retried, and logged as a configuration error. `429` and `5xx` → retried with the outbox's backoff (1, 2, 4, 8 minutes, 5 attempts) | Retrying everything: a bad address would be retried 5 times. Failing on `401`: a key fixed within the hour would still lose those emails |
| Click and open tracking | Off on every message (`TrackClicks` and `TrackOpens` disabled) | Click tracking rewrites links through Mailjet's servers, which would carry the one-time reset and verify tokens; and opens are not what this card is about |
| Webhook route | `POST /webhooks/mailjet`, outside `/api/v1`, registered **before** the CSRF checks and `express.json()`, with its own `express.json({ limit: "1mb" })` (EXP-2) | Under `/api/v1` after the global parser: Mailjet sends batches of events, and the global 100 kB limit would refuse a big one. It's also server-to-server, so the browser CSRF layers don't apply |
| Webhook authentication | HTTP Basic, `MAILJET_WEBHOOK_USER` and `MAILJET_WEBHOOK_PASSWORD` (32+ random bytes), compared with `timingSafeEqual`. Either unset → the route answers `404` (off) | No authentication: anyone who finds the URL could mark emails as bounced |
| Events stored | `sent`, `bounce`, `blocked`, `spam`, `unsub` into `email_events`. `open` and `click` are accepted and ignored (tracking is off anyway). Unknown event types are ignored | Storing the raw payload: it has the recipient's address and, for opens, IP and user agent, which the store doesn't need |
| What an event may change | Only `email_outbox.delivery_status` (new column): `delivered`, `bounced`, `blocked`, `spam`, `unsubscribed`. A later event never overwrites a worse one (spam > blocked > bounced > delivered) | Disabling a user or an address on a bounce: a forged event could then lock someone out (Mailjet's events aren't signed) |
| Answering Mailjet | `200` once the batch is handled, also for duplicates and unknown message ids, so Mailjet doesn't retry them. `401` for bad credentials, `400` for a body that isn't an event or an array of events | `4xx` for unknown ids: Mailjet would retry the same batch for hours |
| Personal data | `email_events` keeps no address, IP or user agent; the outbox row has the address. Events older than 90 days are deleted by `auth-cleanup` (M7) | Keeping events forever: they serve debugging delivery, not history |
| Test email | `npm run email:test -w be -- you@example.com [--template welcome]`: queues the email through `enqueueEmail` and flushes it, so it travels the same path as every other email, and prints the outbox row and Mailjet's message id | Sending straight through the transport: it would skip the path the card is about |
| Sender | `EMAIL_FROM` must be an address Mailjet has verified: a single verified address at first, any address on the authenticated domain after MAIL-9 | Any address: Mailjet refuses unverified senders |

---

## 1. Feature Description

### 1.1 Why?

Every email the store sends today (welcome, verify, reset, the account notices, "your cart changed") is queued in `email_outbox` and printed to the API log by the `log` transport. Nobody receives them. The card asks for a real provider through its SDK and its SMTP relay, a welcome template, a template with placeholders, delivery events, and the account security that comes with it (2FA, domain authentication).

### 1.2 Goal

- Queued emails reach real inboxes through Mailjet, by API or SMTP, chosen by one variable. Nothing that calls `enqueueEmail` changes.
- The welcome and "your cart changed" emails are Mailjet templates with placeholders, edited in Mailjet's editor.
- Every email's fate (delivered, bounced, blocked, marked as spam) is visible next to its outbox row.
- A failing or unreachable Mailjet never loses an email: the outbox retries, as it does now.

### 1.3 The two templates

| Name | Mailjet template | Variables | Sent when |
|---|---|---|---|
| `welcome` | `MAILJET_TEMPLATE_WELCOME` | `{{var:name}}` (the data `auth.service.js` already queues) | Registration (already queued by `auth.service.js`) |
| `cart-changed` | `MAILJET_TEMPLATE_CART_CHANGED` | `{{var:name}}`, `{{var:cartUrl}}`, and a loop: `{% for item in var:items %}{{item.name}}{% endfor %}` | A product in the customer's cart is discontinued (`notifyDiscontinued`, CART_DFA). Until the staff discontinue action exists (the items editing DFA), it's sent by `npm run email:test -- --template cart-changed` with sample data |

Both are created in Mailjet's template editor with `TemplateLanguage` on. Their HTML and text live in Mailjet, and a copy of each is kept in `be/src/modules/email/mailjet-templates/` so the repo shows what was sent.

### 1.4 Delivery status

| `delivery_status` | Set by | Means |
|---|---|---|
| `NULL` | | Sent, no event yet (or not sent through Mailjet) |
| `delivered` | `sent` event | The recipient's server accepted it |
| `bounced` | `bounce` | Refused by the recipient's server (`hard_bounce` kept in the event's details) |
| `blocked` | `blocked` | Mailjet didn't send it (for example, the address bounced before) |
| `spam` | `spam` | The recipient marked it as spam |
| `unsubscribed` | `unsub` | Only from a list email; recorded if it ever comes |

### 1.5 Challenges / Risks

| Risk | Handling |
|---|---|
| A forged event (the webhook isn't signed) | Basic auth with a long secret, HTTPS, a strict shape, only known message ids, and the narrow effect: a forged event can at worst change a delivery status label. Nothing is disabled, deleted or re-sent because of an event |
| A replayed event | The unique index makes it a no-op |
| The credentials leak | Rotate the key in Mailjet and the webhook password in `.env` and Mailjet's event settings. Neither appears in logs (the request logger never logs headers or URLs' userinfo) |
| Emails land in spam before MAIL-9 | Expected while the sender is a single verified address, especially a free-mail address (Gmail and Yahoo check DMARC). MAIL-9's SPF and DKIM records fix it. Evidence screenshots can be taken from the spam folder until then |
| The daily cap (200) | The outbox retries a `429` with backoff. Development uses Mailpit |
| The webhook needs a public HTTPS URL | A tunnel during development (`cloudflared tunnel --url http://localhost:8000`). Its URL changes per run, so Mailjet's event setting is updated each time |
| Tests sending real email | Tests never reach Mailjet: Nock intercepts the API, an in-process SMTP server catches SMTP |

---

## 2. Non-Functional Requirements

| Attribute | Requirement |
|---|---|
| **Reliability** | At-least-once delivery stays the outbox's job (AUTH_DFA 4.6). A Mailjet outage delays emails and loses none. The webhook is idempotent |
| **Performance** | Sending is outside every request (after commit) and outside every transaction. The webhook handles a batch of up to 1,000 events in one insert |
| **Security** | Keys only in `.env`. Tracking off, so one-time links never pass through Mailjet's redirects. The webhook fails closed (off when unconfigured, `401` on a wrong password). `email_events` holds no personal data beyond ids |
| **Scalability** | Any number of API processes can flush (`SKIP LOCKED`) and receive webhooks (the unique index decides) |
| **Observability** | `provider`, `provider_message_id` and `delivery_status` on each outbox row; one log line per send and per webhook batch, with counts; the staff dashboard gains an "Email" section (sent, failed, bounced in the last 7 days) |

**Not affected:** every caller of `enqueueEmail`, the templates other than `welcome` and `cart-changed`, auth, the cart and the front end.

---

## 3. Sequence Diagrams

### 3.1 Sending through the API (MAIL-2, MAIL-4, MAIL-6)

```mermaid
sequenceDiagram
    autonumber
    participant S as be (any service)
    participant O as outbox (be or worker)
    participant DB as PostgreSQL
    participant MJ as Mailjet Send API

    S->>DB: INSERT email_outbox (template welcome, data, status pending) in the caller's transaction
    Note over S,O: after commit: flush
    O->>DB: claim due rows (FOR UPDATE SKIP LOCKED), status sending
    alt recipient on a reserved domain (@my-store.local seeds, @example.com, .test, .invalid, .localhost)
        O->>DB: status failed, last_error "Not sent: … reserved domain" (no request to Mailjet)
    end
    O->>MJ: POST /v3.1/send {From, To, CustomID: outboxId, TemplateID + Variables, tracking off}
    alt 200 success
        MJ-->>O: Messages[0].To[0].MessageUUID
        O->>DB: status sent, provider mailjet, provider_message_id
    else 400 (bad address)
        O->>DB: status failed, last_error (permanent, no retry)
    else 429 / 5xx / timeout
        O->>DB: status pending, next_attempt_at = now() + backoff
    end
```

The app's own flows use this path in development too (`EMAIL_TRANSPORT=mailjet` in `.env` since 2026-11-30): registration (welcome, verify-email), password reset and change, email change, account deletion, and cart-changed. `welcome` and `cart-changed` go as Mailjet templates; the other seven as the app's own rendering (`HTMLPart`, `TextPart`). A transport that reaches real inboxes declares `deliversToInboxes`, and the outbox then refuses reserved domains before the request: the seeded accounts would otherwise bounce, and bounces cost the free plan's 200 emails a day and the sender's reputation. `log` and test stubs don't declare it, so they still take any address.

### 3.2 A delivery event (MAIL-7)

```mermaid
sequenceDiagram
    autonumber
    participant MJ as Mailjet
    participant T as tunnel (HTTPS)
    participant API as be POST /webhooks/mailjet
    participant DB as PostgreSQL

    MJ->>T: POST https://user:pass@…/webhooks/mailjet [{event: "bounce", Message_GUID, CustomID, time, …}]
    T->>API: same request, Authorization: Basic …
    API->>API: timingSafeEqual(user, password), else 401
    API->>API: shape check (object or array of events), else 400
    API->>DB: INSERT email_events … ON CONFLICT DO NOTHING (only rows whose Message_GUID is in email_outbox)
    API->>DB: UPDATE email_outbox SET delivery_status (only towards a worse status)
    API-->>MJ: 200 (also for duplicates and unknown ids)
```

---

## 4. Actions

### 4.1 `be`: email module

| File | Content |
|---|---|
| `transports/mailjet.transport.js` (built) | `createMailjetTransport({ apiKey, secretKey, templates, sandbox, timeoutMs })` (a 10 s timeout by default). Builds the v3.1 message: `From` from `EMAIL_FROM`, `To`, `CustomID`, `TrackClicks: "disabled"`, `TrackOpens: "disabled"`; `TemplateID`, `TemplateLanguage: true` and `Variables` when the template has an id, else `Subject`, `TextPart`, `HTMLPart`. Returns `{ messageId }` (the `MessageUUID`). Maps errors to `permanent` (table above). `sandbox` sets `SandboxMode` (validated by Mailjet, not delivered) |
| `transports/smtp.transport.js` | `createSmtpTransport({ url })` with Nodemailer. Sends the rendered email, with `X-MJ-CustomID: outboxId` so Mailjet's events still match. `EAUTH` and `5xx` replies with a permanent code → `permanent` |
| `transports/index.js` | `case "mailjet"` (built) and `case "smtp"` |
| `test-email.service.js` (built) | `sendTestEmail({ to, template, name })` with sample data for `welcome` and `cart-changed`, for `npm run email:test` |
| `email-events.service.js` | `recordMailjetEvents(events)`: validates, filters to known message ids, inserts, updates `delivery_status`. Returns counts for the log line |
| `email-webhooks.routes.js` | `POST /webhooks/mailjet`: its own `express.json({ limit: "1mb" })`, the Basic auth check, then the service. Its `@openapi` block |
| `mailjet-templates/welcome.html`, `cart-changed.html` (+ `.txt`), `README.md` (built) | Copies of the two Mailjet templates, and how to create and publish them in Mailjet. A unit test checks they use only the variables the app sends. Template sends carry `TemplateErrorReporting` (the sender address), because Mailjet drops an email whose template fails to render |
| `index.js` | Exports `emailWebhooksRouter` |

### 4.2 `be`: elsewhere

| File | Change |
|---|---|
| `config/env.js` | `email.mailjet` (`apiKey`, `secretKey`, `templates.welcome`, `templates.cartChanged`, `sandbox`, `webhookUser`, `webhookPassword`), `email.smtpUrl` |
| `assertServerEnv` | Allows `mailjet` (built) and `smtp`. The email checks are `emailEnvProblems()`, also run by `email:test`. `mailjet` needs the key and secret, `smtp` needs `SMTP_URL`; a webhook password shorter than 32 characters is refused |
| `app/create-app.js` | Mounts `emailWebhooksRouter` where the M8 comment already says: after `/uploads`, before `requireJsonBody`, `express.json()` and `requireTrustedOrigin` |
| `models/email-event.js`, `models/email-outbox.js` | The new model, and `deliveryStatus` |
| `modules/dashboard/` | An "Email" section: sent, failed and per delivery status over 7 days (`COUNT … FILTER`, `GROUP BY`) |
| `jobs/` (M7's `auth-cleanup`) | Also deletes `email_events` older than 90 days |
| `scripts/email-test.js` | `npm run email:test` (MAIL-3) |
| `docker-compose.yml` | `mailpit` service, profile `mail`; the email variables passed to `be` and `worker` |

### 4.3 Configuration

| Variable | Example | Meaning |
|---|---|---|
| `EMAIL_TRANSPORT` | `mailjet`, `smtp`, `log` | Which transport sends |
| `EMAIL_FROM` | `my_store <hello@your-domain>` | A sender Mailjet has verified |
| `MAILJET_API_KEY`, `MAILJET_SECRET_KEY` | from Mailjet → API Key Management | The API transport's credentials |
| `MAILJET_TEMPLATE_WELCOME`, `MAILJET_TEMPLATE_CART_CHANGED` | `6543210` | Template ids; unset → the local rendering is sent |
| `MAILJET_SANDBOX` | `false` | `true`: Mailjet validates and delivers nothing |
| `SMTP_URL` | `smtp://KEY:SECRET@in-v3.mailjet.com:587` or `smtp://localhost:1025` | The SMTP transport's server |
| `MAILJET_WEBHOOK_USER`, `MAILJET_WEBHOOK_PASSWORD` | `mailjet`, `openssl rand -base64 32` | The webhook's Basic auth; unset → the route is off |

### 4.4 `fe`

No change.

---

## 5. C4 Diagrams

`cart-c4-container.puml`: the external system becomes "Mailjet (email provider)", with two new relations, `Mailjet → be: delivery events (HTTPS webhook, Basic auth)` and `be → Mailjet: send (Send API v3.1 or SMTP relay)`. A container for Mailpit is not drawn: it's a development tool.

---

## 6. Database Structure

### New

```dbml
Table email_events {
  id                  bigint       [pk, increment]
  outbox_id           bigint       [ref: > email_outbox.id, not null, note: 'ON DELETE CASCADE: an event means nothing without its email']
  provider            varchar(32)  [not null, note: 'mailjet']
  provider_message_id varchar(255) [not null, note: 'Message_GUID, the same UUID as email_outbox.provider_message_id']
  event               varchar(16)  [not null, note: 'CHECK IN (sent, bounce, blocked, spam, unsub)']
  occurred_at         timestamptz  [not null, note: 'The event time Mailjet reports']
  details             jsonb        [not null, default: '{}', note: 'error, error_related_to, hard_bounce. No address, IP or user agent']
  received_at         timestamptz  [not null, default: `now()`]

  indexes {
    (provider, provider_message_id, event, occurred_at) [unique, name: 'email_events_dedupe_key']
    outbox_id [name: 'email_events_outbox_id_idx']
    received_at [name: 'email_events_received_at_idx', note: 'The 90-day cleanup']
  }
}
```

### Changed

```dbml
Table email_outbox {
  delivery_status varchar(16) [note: 'New, NULL until an event. CHECK IN (delivered, bounced, blocked, spam, unsubscribed)']
  indexes {
    (provider, provider_message_id) [name: 'email_outbox_provider_message_idx', note: 'New: matches a webhook event to its row']
  }
}
```

### Removed

None.

---

## 7. API Documentation

| Route | Request | Responses |
|---|---|---|
| `POST /webhooks/mailjet` (outside `/api/v1`) | `Authorization: Basic …` (from the credentials in the URL set in Mailjet). Body: one event object, or an array of them (Mailjet's "group events" setting) | `200 { received, stored, duplicates, ignored }`. `401 UNAUTHENTICATED` (missing or wrong credentials). `400 VALIDATION_FAILED` (not an event or an array of events, or over 1,000). `413` (over 1 MB). `404` when the webhook credentials aren't configured |

No other route changes. `be/openapi.json` is re-exported.

---

## 8. Test Coverage Requirements

Baseline: 98.3 / 91.3 / 99.1 / 99.1 (2026-11-28, `f35717f`). The gate (85 / 80) must still pass. Nock intercepts every call to `api.mailjet.com`; an in-process SMTP server (`smtp-server`, dev dependency) catches SMTP. No test reaches Mailjet.

| Area | Cases | Tags |
|---|---|---|
| Mailjet transport | The request body: sender, recipient, `CustomID`, tracking off; rendered content for a template without an id; `TemplateID` and `Variables` for `welcome` and `cart-changed` with ids. `200` → the `MessageID`. `400` → permanent. `401`, `429`, `500` and a timeout → retryable. `MAILJET_SANDBOX` sets `SandboxMode` | `[MAIL-2]` `[MAIL-6]` `[TEST-9]` |
| Through the outbox | A registration queues `welcome`; the flush sends it through Mailjet (Nock), the row becomes `sent` with the message id; a `400` makes it `failed` after one attempt; a `500` leaves it `pending` with backoff | `[MAIL-4]` `[TEST-9]` |
| SMTP transport | The in-process server receives the rendered email with `X-MJ-CustomID`; an authentication failure is permanent | `[MAIL-5]` |
| Config | `mailjet` without a key, `smtp` without `SMTP_URL`, a short webhook password: the server refuses to start, naming the variable | `[MAIL-2]` |
| Webhook auth | No header, a wrong user, a wrong password → `401`. Credentials unset → `404` | `[MAIL-7]` |
| Webhook events | One event and a batch. A `bounce` for a known message: one row, `delivery_status` `bounced`. The same batch twice: stored once. An unknown message id: ignored, `200`. `open` and unknown types: ignored. `delivered` after `spam` leaves `spam`. A body that isn't events → `400`. Over 1 MB → `413` | `[MAIL-7]` |
| Route order | The webhook works with a body over the global 100 kB limit and without an `Origin` header, which the routes after the CSRF layers would refuse | `[EXP-2]` |
| Test command | `email:test` queues and flushes one row and prints its ids (Nock) | `[MAIL-3]` |
| Dashboard | The Email section's counts match factory-built rows | `[EXP-9]` |

---

## 9. Your side, and the evidence

Some card items are account and DNS work that only the account owner can do, and some evidence is a screenshot of a received email. Each goes in `.docs/evidence/`, with keys and passwords hidden.

| ID | Task | Evidence |
|---|---|---|
| MAIL-1 | Sign up (free plan), verify a sender address, create the API key, put key and secret in `.env` | The emails sent with it (`MAIL-3.png`); `.env` is git-ignored and never shown |
| MAIL-8 | Turn on 2FA (Account Settings → Two-factor authentication), save the recovery keys somewhere safe | `MAIL-8.png` |
| MAIL-9 | Add your domain in Mailjet (Sender domains & addresses), create its SPF and DKIM TXT records (and a DMARC record) at your DNS host, wait until Mailjet shows them verified, then switch `EMAIL_FROM` to an address on that domain | `MAIL-9.png` |
| MAIL-6 (and MAIL-4) | Create the two templates in Mailjet's editor from the copies in `mailjet-templates/`, put their ids in `.env` | `MAIL-6.png` (the email received, placeholders filled) |
| MAIL-7 | Run the tunnel, set the event URL with the webhook credentials in Mailjet (Account Settings → Event notifications), with "group events" on | `email_events` rows, `MAIL-7.md` |
| MAIL-3, MAIL-4, MAIL-5 | Run the commands and screenshot what arrives | `MAIL-3.png`, `MAIL-4.png`, `MAIL-5.png` |

---

## Decisions that change other documents

Updated when this DFA is approved.

| Document said | This DFA | Why |
|---|---|---|
| Guide section 1, 2, 10.9 and 13.13: SendGrid | Mailjet (the card allows either) | The trial (Why Mailjet) |
| Guide section 3: `@sendgrid/mail`, Nodemailer, Mailpit | `node-mailjet`, Nodemailer, Mailpit | As above |
| Guide 10.9 MAIL-7: "signature check, dedupe on `sg_event_id`" | Basic auth and the narrow effect; dedupe on message id, event and time | Mailjet doesn't sign events |
| Guide 10.5 TEST-9: "Mock SendGrid API" | Mock the Mailjet Send API | Provider |
| Guide section 11: the SendGrid trial and domain risks | Mailjet's daily cap and unsigned webhooks; the domain risk stays | Provider |
| AUTH_DFA 4.6: "What M8 adds: `sendgrid.transport.js`", SendGrid custom args | `mailjet.transport.js`, `CustomID` | Provider |
| `transports/index.js` and `email.templates.js` comments: SendGrid, `dynamic_template_data` | Mailjet, `TemplateID` and `Variables` | Provider |
| CRON_DFA 1.3: `auth-cleanup` deletes sessions, tokens, audit rows and `job_runs` | Also `email_events` after 90 days | Personal data stays short-lived |
| `cart-c4-container.puml`: "SendGrid from M8" | Mailjet, with the webhook relation | Provider |

---

## Out of scope

Suppressing addresses that bounced or complained (the store would stop emailing them; noted for later, and it would need signed events or a check against Mailjet's API before acting). Marketing email, contact lists and unsubscribe links. Open and click tracking. Moving the outbox poll into the worker (CRON_DFA's `flush-email-outbox`). Inbound email.

---

## Questions for the reviewer

1. **MAIL-8's wording** names SendGrid. Is 2FA on the Mailjet account accepted? Default: yes, the card's title allows either provider.
2. **A domain for MAIL-9.** Which domain or subdomain? Without one, MAIL-9 stays open and emails are more likely to land in spam.
3. **Bounces.** Should a hard bounce stop further emails to that address? Default: recorded only (Out of scope).
