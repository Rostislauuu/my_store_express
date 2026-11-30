// [MAIL-4] [MAIL-6] The Mailjet template copies (src/modules/email/mailjet-templates/) use only
// the variables the app sends. Mailjet doesn't deliver an email whose template it can't
// render, so a renamed field would otherwise show up only as missing emails.
const fs = require("node:fs");
const path = require("node:path");

const { SAMPLES } = require("../../src/modules/email/test-email.service");

const DIR = path.resolve(__dirname, "../../src/modules/email/mailjet-templates");
const read = (file) => fs.readFileSync(path.join(DIR, file), "utf8");

function variablesOf(source) {
  const vars = new Set([...source.matchAll(/\{\{\s*var:(\w+)/g), ...source.matchAll(/in\s+var:(\w+)/g)].map((m) => m[1]));
  const itemFields = new Set([...source.matchAll(/\{\{\s*item\.(\w+)/g)].map((m) => m[1]));
  return { vars: [...vars].sort(), itemFields: [...itemFields].sort() };
}

describe("Mailjet template copies [MAIL-4] [MAIL-6]", () => {
  for (const template of ["welcome", "cart-changed"]) {
    it(`${template}: HTML and text use the same variables, all of which the app sends`, () => {
      const html = variablesOf(read(`${template}.html`));
      const text = variablesOf(read(`${template}.txt`));
      const data = SAMPLES[template]("Ana");
      const sentFields = Object.keys(data).sort();
      const sentItemFields = Object.keys(data.items?.[0] ?? {}).sort();

      expect(text).to.deep.equal(html);
      expect(html.vars.length).to.be.greaterThan(0);
      for (const name of html.vars) expect(sentFields).to.include(name);
      for (const field of html.itemFields) expect(sentItemFields).to.include(field);
    });
  }

  it("cart-changed loops over every item and links to the cart", () => {
    expect(variablesOf(read("cart-changed.html"))).to.deep.equal({
      vars: ["cartUrl", "items", "name"],
      itemFields: ["message", "name"],
    });
    expect(read("cart-changed.html")).to.match(/\{% for item in var:items %\}[\s\S]+\{% endfor %\}/);
  });
});
