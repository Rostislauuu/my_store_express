// [SEQ-5] [SEQ-6] [SEQ-8] [EXP-3] [EXP-7] [EXP-8] Catalog endpoints through HTTP, every
// code in ITEMS_DFA section 7.
const fs = require("node:fs");
const { randomUUID } = require("node:crypto");
const path = require("node:path");

const sharp = require("sharp");
const request = require("supertest");

const { createApp } = require("../../src/app");
const { env } = require("../../src/config/env");
const { invalidateCatalog } = require("../../src/modules/catalog");
const { AuditEvent, Product, ProductImage, sequelize } = require("../../src/models");
const { logger } = require("../../src/shared/logger");
const { addLine, createProduct, createUser } = require("../factories");
const { anonymous, as } = require("../helpers/api");
const { countQueries, resetDatabase } = require("../helpers/db");

const app = createApp();
const PRODUCTS_DIR = path.join(env.uploads.dir, "products");

const picture = (width = 800, height = 600, format = "png") =>
  sharp({ create: { width, height, channels: 3, background: "#fbcfe8" } })[format]().toBuffer();

const filesOnDisk = () => (fs.existsSync(PRODUCTS_DIR) ? fs.readdirSync(PRODUCTS_DIR).sort() : []);

const setCreatedAt = (product, createdAt) =>
  sequelize.query("UPDATE products SET created_at = :createdAt WHERE id = :id", {
    replacements: { createdAt, id: product.id },
  });

const DETAILS = { name: "Desk lamp", description: "Warm light.\nBrass base.", priceCents: 6000, onHand: 5 };

/** POST /staff/products as multipart: a data part and pictures [{ buffer, filename }]. */
function createItem(api, data = DETAILS, pictures = []) {
  let req = api.post("/staff/products").field("data", typeof data === "string" ? data : JSON.stringify(data));
  for (const { buffer, filename = "photo.png", contentType = "image/png" } of pictures) {
    req = req.attach("images", buffer, { filename, contentType });
  }
  return req;
}

const fieldErrors = (res) => res.body.error.fields;

describe("Catalog endpoints", () => {
  let staff;
  let staffApi;

  beforeEach(async () => {
    await resetDatabase();
    fs.rmSync(PRODUCTS_DIR, { recursive: true, force: true });
    staff = await createUser({ role: "staff" });
    staffApi = as(staff);
  });

  describe("POST /staff/products", () => {
    it("creates an active item, its pictures in order, the files and one audit row", async () => {
      const pictures = [
        { buffer: await picture(2400, 1200, "jpeg"), filename: "front.jpg", contentType: "image/jpeg" },
        { buffer: await picture(500, 500, "webp"), filename: "side.webp", contentType: "image/webp" },
      ];

      const res = await createItem(staffApi, DETAILS, pictures);

      expect(res.status).to.equal(201);
      expect(res.headers["cache-control"]).to.equal("no-store");
      const { product } = res.body;
      expect(product).to.include({
        name: "Desk lamp",
        description: "Warm light.\nBrass base.",
        priceCents: 6000,
        status: "active",
        onHand: 5,
        reserved: 0,
        available: 5,
        imageCount: 2,
      });
      expect(product.images.map(({ width, height }) => [width, height])).to.deep.equal([
        [1600, 800],
        [500, 500],
      ]);
      expect(product.image).to.deep.equal({
        url: product.images[0].url,
        thumbUrl: product.images[0].thumbUrl,
        width: 1600,
        height: 800,
      });
      expect(product.images[0].url).to.match(new RegExp(`^${env.uploads.publicUrl}/products/[0-9a-f-]{36}\\.webp$`));

      const rows = await ProductImage.findAll({ where: { productId: product.id }, order: [["position", "ASC"]] });
      expect(rows.map((row) => row.position)).to.deep.equal([0, 1]);
      expect(filesOnDisk()).to.have.length(4);
      for (const row of rows) {
        expect(filesOnDisk()).to.include.members([`${row.storageKey}.webp`, `${row.storageKey}-thumb.webp`]);
      }

      const audit = await AuditEvent.findAll({ where: { type: "product_created" } });
      expect(audit).to.have.length(1);
      expect(Number(audit[0].actorUserId)).to.equal(Number(staff.id));
      expect(audit[0].metadata).to.deep.equal({ productId: product.id, name: "Desk lamp", imageCount: 2 });
    });

    it("creates an item with no pictures", async () => {
      const res = await createItem(staffApi, { name: "Notebook", priceCents: 1200, onHand: 0 });
      expect(res.status).to.equal(201);
      expect(res.body.product).to.include({ description: "", image: null, imageCount: 0 });
      expect(res.body.product.images).to.deep.equal([]);
    });

    it("lets admins create too", async () => {
      const admin = await createUser({ role: "admin" });
      expect((await createItem(as(admin))).status).to.equal(201);
    });

    it("ignores fields that aren't on the form: a new item is always active", async () => {
      const res = await createItem(staffApi, { ...DETAILS, status: "discontinued", reserved: 3 });
      expect(res.status).to.equal(201);
      expect(res.body.product).to.include({ status: "active", reserved: 0 });
    });

    it("refuses a customer before reading the body, and a request without a session", async () => {
      const customer = await createUser();
      const asCustomer = await createItem(as(customer), DETAILS, [{ buffer: await picture() }]);
      expect(asCustomer.status).to.equal(403);
      expect(asCustomer.body.error.code).to.equal("FORBIDDEN");

      const signedOut = await createItem(anonymous(), DETAILS, [{ buffer: await picture() }]);
      expect(signedOut.status).to.equal(401);

      expect(await Product.count()).to.equal(0);
      expect(filesOnDisk()).to.deep.equal([]);
    });

    it("refuses each bad field with a message on it", async () => {
      const cases = [
        [{ ...DETAILS, name: "" }, "name"],
        [{ ...DETAILS, name: "x".repeat(121) }, "name"],
        [{ ...DETAILS, name: "<b>Lamp</b>" }, "name"],
        [{ ...DETAILS, name: "Desk\nlamp" }, "name"],
        [{ ...DETAILS, description: "Bright​light" }, "description"],
        [{ ...DETAILS, description: "x".repeat(2001) }, "description"],
        [{ ...DETAILS, priceCents: 0 }, "priceCents"],
        [{ ...DETAILS, priceCents: "6000" }, "priceCents"],
        [{ ...DETAILS, priceCents: 60.5 }, "priceCents"],
        [{ ...DETAILS, priceCents: 10_000_001 }, "priceCents"],
        [{ ...DETAILS, onHand: -1 }, "onHand"],
        [{ ...DETAILS, onHand: 100_001 }, "onHand"],
      ];
      for (const [data, field] of cases) {
        const res = await createItem(staffApi, data);
        expect(res.status, JSON.stringify(data).slice(0, 60)).to.equal(400);
        expect(res.body.error.code).to.equal("VALIDATION_FAILED");
        expect(fieldErrors(res).map((error) => error.field)).to.deep.equal([field]);
      }
      expect(await Product.count()).to.equal(0);
    });

    it("refuses a missing, invalid or non-object data part", async () => {
      for (const data of ["not json", "[1, 2]", "null"]) {
        const res = await createItem(staffApi, data);
        expect(res.status).to.equal(400);
        expect(fieldErrors(res)[0].field).to.equal("data");
      }

      const noData = await staffApi.post("/staff/products").attach("images", await picture(), "a.png");
      expect(noData.status).to.equal(400);
      expect(fieldErrors(noData)[0].field).to.equal("data");

      // JSON passes the CSRF layer here, but the route only takes the multipart shape.
      const json = await staffApi.post("/staff/products").send(DETAILS);
      expect(json.status).to.equal(400);
      expect(fieldErrors(json)[0].field).to.equal("data");
    });

    it("refuses six pictures, a picture over 5 MB and a part with another name", async () => {
      const png = await picture(40, 40);
      const six = await createItem(staffApi, DETAILS, Array.from({ length: 6 }, () => ({ buffer: png })));
      expect(six.status).to.equal(400);
      expect(fieldErrors(six)).to.deep.equal([{ field: "images", message: "Add up to 5 pictures" }]);

      const big = Buffer.concat([png, Buffer.alloc(5 * 1024 * 1024)]);
      const tooBig = await createItem(staffApi, DETAILS, [{ buffer: big }]);
      expect(tooBig.status).to.equal(400);
      expect(fieldErrors(tooBig)).to.deep.equal([{ field: "images", message: "Each picture must be 5 MB or smaller" }]);

      const wrongPart = await staffApi
        .post("/staff/products")
        .field("data", JSON.stringify(DETAILS))
        .attach("photo", png, "a.png");
      expect(wrongPart.status).to.equal(400);
      expect(fieldErrors(wrongPart)[0].field).to.equal("images");

      expect(await Product.count()).to.equal(0);
      expect(filesOnDisk()).to.deep.equal([]);
    });

    it("refuses disguised files and names each one, writing nothing", async () => {
      const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
      const polyglot = Buffer.concat([(await picture(10, 10)).subarray(0, 8), Buffer.from("<html><script>x</script>")]);

      const res = await createItem(staffApi, DETAILS, [
        { buffer: await picture() },
        { buffer: svg, filename: "logo.svg", contentType: "image/svg+xml" },
        { buffer: polyglot, filename: "фото.png" },
        { buffer: await picture(20, 20, "gif"), filename: "anim.gif", contentType: "image/gif" },
      ]);

      expect(res.status).to.equal(400);
      expect(fieldErrors(res)).to.deep.equal([
        { field: "images", message: "logo.svg: use a JPEG, PNG or WebP picture." },
        { field: "images", message: "фото.png: this file couldn't be read as a picture." },
        { field: "images", message: "anim.gif: use a JPEG, PNG or WebP picture." },
      ]);
      expect(await Product.count()).to.equal(0);
      expect(filesOnDisk()).to.deep.equal([]);
    });

    it("refuses a taken name, ignoring case, and removes the pictures it wrote", async () => {
      await createProduct({ name: "Desk Lamp" });

      const res = await createItem(staffApi, DETAILS, [{ buffer: await picture() }]);

      expect(res.status).to.equal(409);
      expect(res.body.error).to.deep.equal({
        code: "NAME_TAKEN",
        message: "An item with this name already exists.",
        fields: [{ field: "name", message: "An item with this name already exists." }],
      });
      expect(await ProductImage.count()).to.equal(0);
      expect(filesOnDisk()).to.deep.equal([]);
    });

    it("lets exactly one of two simultaneous creates with one name through", async () => {
      const [first, second] = await Promise.all([createItem(staffApi), createItem(as(staff))]);
      expect([first.status, second.status].sort()).to.deep.equal([201, 409]);
      expect(await Product.count()).to.equal(1);
    });

    it("leaves no product, picture row or file when the transaction fails", async () => {
      const original = ProductImage.bulkCreate;
      const originalError = logger.error;
      ProductImage.bulkCreate = async () => {
        throw new Error("disk full");
      };
      logger.error = () => {};
      try {
        const res = await createItem(staffApi, DETAILS, [{ buffer: await picture() }]);
        expect(res.status).to.equal(500);
      } finally {
        ProductImage.bulkCreate = original;
        logger.error = originalError;
      }
      expect(await Product.count()).to.equal(0);
      expect(await AuditEvent.count({ where: { type: "product_created" } })).to.equal(0);
      expect(filesOnDisk()).to.deep.equal([]);
    });

    it("refuses a foreign origin and a body that is neither JSON nor multipart", async () => {
      const foreign = await request(app)
        .post("/api/v1/staff/products")
        .set("Origin", "https://evil.example")
        .field("data", JSON.stringify(DETAILS));
      expect(foreign.status).to.equal(403);
      expect(foreign.body.error.code).to.equal("ORIGIN_NOT_ALLOWED");

      const text = await staffApi.post("/staff/products").set("Content-Type", "text/plain").send("name=x");
      expect(text.status).to.equal(415);
    });
  });

  describe("multipart is allowed on one route only", () => {
    it("is refused with 415 on any other path or method", async () => {
      const png = await picture(10, 10);
      const otherPath = await as(staff).post("/cart/items").field("productId", "1").attach("images", png, "a.png");
      expect(otherPath.status).to.equal(415);

      const otherMethod = await as(staff).patch("/staff/products").field("data", "{}");
      expect(otherMethod.status).to.equal(415);
    });
  });

  describe("GET /products", () => {
    let lamp;
    let mug;
    let poster;

    beforeEach(async () => {
      lamp = await createProduct({ name: "Desk lamp", price: 6000, onHand: 3, reserved: 1 });
      mug = await createProduct({ name: "Mug", price: 1500 });
      poster = await createProduct({ name: "Poster", price: 2000, status: "discontinued" });
      await setCreatedAt(poster, "2026-11-01T10:00:00.000Z");
      await setCreatedAt(lamp, "2026-11-10T00:00:00.000Z");
      await setCreatedAt(mug, "2026-11-12T08:00:00.000Z");
    });

    const names = (res) => res.body.items.map((item) => item.name);

    it("needs no session, lists on-sale products newest first, and isn't cached", async () => {
      const res = await anonymous().get("/products");

      expect(res.status).to.equal(200);
      expect(res.headers["cache-control"]).to.equal("no-store");
      expect(names(res)).to.deep.equal(["Mug", "Desk lamp"]);
      expect(res.body).to.include({ page: 1, pageSize: 20, total: 2 });
      expect(res.body.items[1]).to.deep.equal({
        id: Number(lamp.id),
        name: "Desk lamp",
        priceCents: 6000,
        status: "active",
        isTop: false,
        available: 2,
        image: null,
        createdAt: "2026-11-10T00:00:00.000Z",
      });
    });

    it("marks top items with isTop, which the list, product page and staff list all carry", async () => {
      await lamp.update({ isTop: true });

      const list = await anonymous().get("/products");
      const detail = await anonymous().get(`/products/${lamp.id}`);
      const staff = await as(await createUser({ role: "staff" })).get("/staff/products");

      expect(list.body.items.map(({ name, isTop }) => [name, isTop])).to.deep.equal([
        ["Mug", false],
        ["Desk lamp", true],
      ]);
      expect(detail.body.product.isTop).to.equal(true);
      expect(staff.body.items.find((item) => item.name === "Desk lamp").isTop).to.equal(true);
    });

    it("filters by each status and all", async () => {
      expect(names(await anonymous().get("/products?status=discontinued"))).to.deep.equal(["Poster"]);
      expect(names(await anonymous().get("/products?status=all"))).to.deep.equal(["Mug", "Desk lamp", "Poster"]);
    });

    it("filters by created date: from inclusive, to exclusive, at the millisecond", async () => {
      const at = (from, to) => anonymous().get(`/products?status=all&createdFrom=${from}&createdTo=${to}`);
      expect(names(await at("2026-11-10T00:00:00.000Z", "2026-11-12T08:00:00.000Z"))).to.deep.equal(["Desk lamp"]);
      expect(names(await at("2026-11-10T00:00:00.001Z", "2026-11-12T08:00:00.001Z"))).to.deep.equal(["Mug"]);
      // An offset is an instant too: 02:00 at +02:00 is midnight UTC.
      expect(names(await anonymous().get("/products?createdFrom=2026-11-10T02:00:00%2B02:00"))).to.deep.equal([
        "Mug",
        "Desk lamp",
      ]);
    });

    it("sorts by sortingParameter and sortingValue, breaking ties by id in the same direction", async () => {
      const sorted = async (sorting) => names(await anonymous().get(`/products?status=all&${sorting}`));
      expect(await sorted("sortingParameter=createdAt&sortingValue=DESC")).to.deep.equal(["Mug", "Desk lamp", "Poster"]);
      expect(await sorted("sortingParameter=createdAt&sortingValue=ASC")).to.deep.equal(["Poster", "Desk lamp", "Mug"]);
      expect(await sorted("sortingParameter=price&sortingValue=ASC")).to.deep.equal(["Mug", "Poster", "Desk lamp"]);
      expect(await sorted("sortingParameter=price&sortingValue=DESC")).to.deep.equal(["Desk lamp", "Poster", "Mug"]);

      const twin = await createProduct({ name: "Twin mug", price: 1500 });
      // A factory inserts like SQL by hand, which doesn't invalidate the cache (REDIS_DFA).
      await invalidateCatalog();
      expect(Number(twin.id)).to.be.greaterThan(Number(mug.id));
      expect((await sorted("sortingParameter=price&sortingValue=ASC")).slice(0, 2)).to.deep.equal(["Mug", "Twin mug"]);
      expect((await sorted("sortingParameter=price&sortingValue=DESC")).slice(-2)).to.deep.equal(["Twin mug", "Mug"]);
    });

    it("fills a missing half of the sorting with its default: createdAt, DESC", async () => {
      const sorted = async (sorting) => names(await anonymous().get(`/products?status=all&${sorting}`));
      expect(await sorted("sortingParameter=price")).to.deep.equal(["Desk lamp", "Poster", "Mug"]);
      expect(await sorted("sortingValue=ASC")).to.deep.equal(["Poster", "Desk lamp", "Mug"]);
    });

    it("paginates, and a page past the end is empty with the real total", async () => {
      const first = await anonymous().get("/products?status=all&pageSize=2");
      const second = await anonymous().get("/products?status=all&pageSize=2&page=2");
      const past = await anonymous().get("/products?status=all&pageSize=2&page=9");
      expect(names(first)).to.deep.equal(["Mug", "Desk lamp"]);
      expect(names(second)).to.deep.equal(["Poster"]);
      expect(past.body).to.deep.include({ items: [], page: 9, total: 3 });
    });

    it("refuses bad filters", async () => {
      const bad = [
        "status=draft",
        "status=active&status=all",
        "createdFrom=2026-11-10",
        "createdFrom=2026-11-10T00:00:00",
        "createdFrom=2026-02-31T00:00:00Z",
        "createdFrom=2026-11-12T00:00:00Z&createdTo=2026-11-12T00:00:00Z",
        "sortingParameter=name",
        "sortingParameter=price&sortingParameter=createdAt",
        "sortingValue=desc",
        "sortingValue=UP",
        "pageSize=51",
        "page=0",
      ];
      for (const query of bad) {
        const res = await anonymous().get(`/products?${query}`);
        expect(res.status, query).to.equal(400);
        expect(res.body.error.code).to.equal("VALIDATION_FAILED");
      }
    });

    it("carries the cover picture, in two queries whatever the page size", async () => {
      await ProductImage.create({ productId: lamp.id, position: 1, storageKey: randomUUID(), width: 10, height: 10, bytes: 5 });
      const cover = await ProductImage.create({
        productId: lamp.id,
        position: 0,
        storageKey: randomUUID(),
        width: 1600,
        height: 900,
        bytes: 1000,
      });
      for (let n = 0; n < 15; n += 1) await createProduct();

      let res;
      const queries = await countQueries(async () => {
        res = await anonymous().get("/products?pageSize=50");
      });

      expect(queries).to.equal(2);
      const item = res.body.items.find((product) => product.id === Number(lamp.id));
      expect(item.image).to.deep.equal({
        url: `${env.uploads.publicUrl}/products/${cover.storageKey}.webp`,
        thumbUrl: `${env.uploads.publicUrl}/products/${cover.storageKey}-thumb.webp`,
        width: 1600,
        height: 900,
      });
      expect(res.body.total).to.equal(17);
    });
  });

  describe("GET /products/:id", () => {
    const addPicture = (product, position, size = {}) =>
      ProductImage.create({
        productId: product.id,
        position,
        storageKey: randomUUID(),
        width: size.width ?? 800,
        height: size.height ?? 600,
        bytes: 10,
      });
    const urlOf = (image) => `${env.uploads.publicUrl}/products/${image.storageKey}.webp`;

    it("needs no session, carries the description and every picture in order, no stock columns, not cached", async () => {
      const lamp = await createProduct({
        name: "Desk lamp",
        price: 6000,
        onHand: 3,
        reserved: 1,
        description: "Warm light.\nBrass base.",
      });
      // Created out of order, to prove the response follows position.
      const second = await addPicture(lamp, 1);
      const cover = await addPicture(lamp, 0, { width: 1600, height: 900 });

      const res = await anonymous().get(`/products/${lamp.id}`);

      expect(res.status).to.equal(200);
      expect(res.headers["cache-control"]).to.equal("no-store");
      const { product } = res.body;
      expect(product).to.include({
        id: Number(lamp.id),
        name: "Desk lamp",
        priceCents: 6000,
        status: "active",
        available: 2,
        description: "Warm light.\nBrass base.",
      });
      expect(product.images.map((image) => image.url)).to.deep.equal([urlOf(cover), urlOf(second)]);
      expect(product.images[0]).to.include({ width: 1600, height: 900 });
      expect(product.image).to.deep.equal(product.images[0]);
      expect(product).to.not.have.any.keys("onHand", "reserved", "imageCount");
    });

    it("opens a discontinued product, and one without pictures", async () => {
      const poster = await createProduct({ name: "Poster", status: "discontinued" });

      const res = await anonymous().get(`/products/${poster.id}`);

      expect(res.status).to.equal(200);
      expect(res.body.product).to.include({ status: "discontinued", image: null, description: "" });
      expect(res.body.product.images).to.deep.equal([]);
    });

    it("answers 404 for a missing or malformed id", async () => {
      for (const id of ["999999", "0", "abc", "1.5", "-1", "99999999999999999999"]) {
        const res = await anonymous().get(`/products/${id}`);
        expect(res.status, id).to.equal(404);
        expect(res.body.error.code).to.equal("NOT_FOUND");
      }
    });
  });

  describe("GET /products/:id/availability", () => {
    it("reads stock and price from Postgres on every request, never cached", async () => {
      const lamp = await createProduct({ price: 6000, onHand: 3, reserved: 1 });
      const read = () => anonymous().get(`/products/${lamp.id}/availability`);

      const first = await read();
      expect(first.status).to.equal(200);
      expect(first.headers["cache-control"]).to.equal("no-store");
      expect(first.body).to.deep.equal({ productId: Number(lamp.id), status: "active", priceCents: 6000, available: 2 });

      await lamp.update({ reserved: 3, price: 6500 });
      expect((await read()).body).to.include({ available: 0, priceCents: 6500 });

      await lamp.update({ status: "discontinued" });
      expect((await read()).body).to.include({ status: "discontinued" });
    });

    it("answers 404 for a missing or malformed id", async () => {
      expect((await anonymous().get("/products/999999/availability")).status).to.equal(404);
      expect((await anonymous().get("/products/abc/availability")).status).to.equal(404);
    });
  });

  describe("GET /staff/products", () => {
    it("lists every status by default, with stock and picture counts", async () => {
      const lamp = await createProduct({ name: "Desk lamp", onHand: 4, reserved: 1 });
      await createProduct({ name: "Poster", status: "discontinued" });
      await ProductImage.create({ productId: lamp.id, position: 0, storageKey: randomUUID(), width: 1, height: 1, bytes: 1 });
      await ProductImage.create({ productId: lamp.id, position: 1, storageKey: randomUUID(), width: 1, height: 1, bytes: 1 });

      const res = await staffApi.get("/staff/products?sortingParameter=createdAt&sortingValue=ASC");

      expect(res.status).to.equal(200);
      expect(res.headers["cache-control"]).to.equal("no-store");
      expect(res.body.total).to.equal(2);
      expect(res.body.items[0]).to.include({ name: "Desk lamp", onHand: 4, reserved: 1, available: 3, imageCount: 2 });
      expect(res.body.items[1]).to.include({ name: "Poster", status: "discontinued", imageCount: 0 });
      expect(res.body.items[0]).to.not.have.property("images");
    });

    it("needs the staff rank", async () => {
      expect((await as(await createUser()).get("/staff/products")).status).to.equal(403);
      expect((await anonymous().get("/staff/products")).status).to.equal(401);
    });
  });

  describe("/uploads", () => {
    it("serves a created picture with a year-long cache that fe's origin may load", async () => {
      const created = await createItem(staffApi, DETAILS, [{ buffer: await picture() }]);
      const { pathname } = new URL(created.body.product.images[0].thumbUrl);

      const res = await request(app).get(pathname);

      expect(res.status).to.equal(200);
      expect(res.headers["content-type"]).to.equal("image/webp");
      expect(res.headers["cache-control"]).to.include("immutable");
      expect(res.headers["cross-origin-resource-policy"]).to.equal("same-site");
      expect(res.headers["x-content-type-options"]).to.equal("nosniff");
    });

    it("answers 404 for a missing file, and never serves outside the folder", async () => {
      expect((await request(app).get(`/uploads/products/${randomUUID()}.webp`)).status).to.equal(404);
      const traversal = await request(app).get("/uploads/..%2f..%2fpackage.json");
      expect([403, 404]).to.include(traversal.status);
      expect(traversal.text).to.not.include('"name": "be"');
    });
  });

  describe("cart lines", () => {
    it("show the cover's thumbnail", async () => {
      const customer = await createUser();
      const product = await createProduct();
      const cover = await ProductImage.create({
        productId: product.id,
        position: 0,
        storageKey: randomUUID(),
        width: 1,
        height: 1,
        bytes: 1,
      });
      await addLine(customer, product, 1);
      const bare = await createProduct();
      await addLine(customer, bare, 1);

      const res = await as(customer).get("/cart");

      const urls = Object.fromEntries(res.body.cart.items.map((item) => [item.productId, item.imageUrl]));
      expect(urls).to.deep.equal({
        [Number(product.id)]: `${env.uploads.publicUrl}/products/${cover.storageKey}-thumb.webp`,
        [Number(bare.id)]: null,
      });
    });
  });
});
