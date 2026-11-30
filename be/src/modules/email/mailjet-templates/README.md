# Mailjet templates (MAIL-4, MAIL-6)

Copies of the two emails the app sends as Mailjet templates (`MAIL_DFA.md` 1.3). The live versions are in Mailjet; these files are what you paste there, and what the repo shows was sent. Every other email is rendered by `../email.templates.js`.

| File | Template id variable | Variables the app sends |
|---|---|---|
| `welcome.html`, `welcome.txt` | `MAILJET_TEMPLATE_WELCOME` | `name` |
| `cart-changed.html`, `cart-changed.txt` | `MAILJET_TEMPLATE_CART_CHANGED` | `name`, `items` (a list of `{ name, message }`), `cartUrl` |

Syntax is Mailjet's template language: `{{var:name:"there"}}` is a variable with a default, `{% for item in var:items %} … {% endfor %}` is a loop, and `{{item.name}}` is a field of the current item. `test/unit/mailjet-templates.test.js` checks that the files use only the variables the app sends.

## Creating them in Mailjet

For each of the two templates:

1. **Templates → Transactional** (not Marketing: the page title must say "Create a new transactional template") **→ Create a new template → By coding it in HTML → Start coding**.
2. Name it `my_store welcome` (or `my_store cart-changed`).
3. Paste the `.html` file into the HTML part and the `.txt` file into the text part.
4. Subject: `Welcome to my_store` (or `Something in your cart changed`). The app also sends a subject with each email, which replaces this one.
5. Sender: your verified address, the same as `EMAIL_FROM`.
6. Save, then **Publish**. Mailjet sends only the published version.
7. Copy the template's id (the number in its URL or details) into `.env`:

   ```bash
   MAILJET_TEMPLATE_WELCOME="1234567"
   MAILJET_TEMPLATE_CART_CHANGED="1234568"
   ```

## Sending them

With `EMAIL_TRANSPORT=mailjet` and the ids in `.env`:

```bash
EMAIL_TRANSPORT=mailjet npm run email:test -w be -- you@example.com --name Ana
EMAIL_TRANSPORT=mailjet npm run email:test -w be -- you@example.com --template cart-changed --name Ana
```

The second one is the MAIL-6 evidence: a received email whose name and item list came from the placeholders. A registration sends the welcome template too.

If Mailjet can't render a template (a typo in a variable name, say), it accepts the request but doesn't deliver the email. The transport sets `TemplateErrorReporting` to the sender address, so the error arrives there as an email from Mailjet.
