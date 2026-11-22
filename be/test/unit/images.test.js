// [TEST-3] [EXP-7] Picture checks and processing (ITEMS_DFA 4.2). Pictures are generated
// with sharp here, so no binary fixtures are committed.
const sharp = require("sharp");

const { detectImageType } = require("../../src/shared/images/detect-image-type");
const { ImageError, processImage } = require("../../src/shared/images/process-image");

const OPTIONS = { maxInputPixels: 40_000_000, sizes: { full: 1600, thumb: 400 }, quality: 82 };
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const picture = (width, height, format = "png") =>
  sharp({ create: { width, height, channels: 3, background: "#c4b5fd" } })[format]().toBuffer();

async function expectImageError(promise, reason) {
  try {
    await promise;
  } catch (error) {
    expect(error).to.be.instanceOf(ImageError);
    expect(error.reason).to.equal(reason);
    return;
  }
  expect.fail(`expected ImageError ${reason}`);
}

describe("detectImageType", () => {
  it("knows JPEG, PNG and WebP by their first bytes", async () => {
    expect(detectImageType(await picture(20, 20, "jpeg"))).to.equal("jpeg");
    expect(detectImageType(await picture(20, 20, "png"))).to.equal("png");
    expect(detectImageType(await picture(20, 20, "webp"))).to.equal("webp");
  });

  it("refuses everything else, whatever the file claims to be", async () => {
    expect(detectImageType(await picture(20, 20, "gif"))).to.equal(null);
    expect(detectImageType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'))).to.equal(null);
    expect(detectImageType(Buffer.from("%PDF-1.7 something"))).to.equal(null);
    expect(detectImageType(Buffer.alloc(0))).to.equal(null);
    expect(detectImageType(PNG_SIGNATURE)).to.equal(null);
    expect(detectImageType("not a buffer")).to.equal(null);
  });
});

describe("processImage", () => {
  it("re-encodes to WebP at 1600 px and a 400 px thumbnail, keeping the aspect ratio", async () => {
    const result = await processImage(await picture(3200, 1600, "jpeg"), OPTIONS);

    expect(result).to.include({ width: 1600, height: 800 });
    expect(result.bytes).to.equal(result.full.length);
    const full = await sharp(result.full).metadata();
    const thumb = await sharp(result.thumb).metadata();
    expect(full).to.include({ format: "webp", width: 1600, height: 800 });
    expect(thumb).to.include({ format: "webp", width: 400, height: 200 });
  });

  it("never enlarges a small picture", async () => {
    const result = await processImage(await picture(120, 80), OPTIONS);
    expect(result).to.include({ width: 120, height: 80 });
    expect(await sharp(result.thumb).metadata()).to.include({ width: 120, height: 80 });
  });

  it("turns a photo upright by its EXIF orientation, then drops all metadata", async () => {
    // A 300 × 100 photo whose EXIF says "rotate 90°", with an author and a GPS position.
    const photo = await sharp({ create: { width: 300, height: 100, channels: 3, background: "#a7f3d0" } })
      .jpeg()
      .withExif({ IFD0: { Artist: "Ana" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "50/1 27/1 0/1" } })
      .withMetadata({ orientation: 6 })
      .toBuffer();
    expect((await sharp(photo).metadata()).exif).to.be.instanceOf(Buffer);

    const result = await processImage(photo, OPTIONS);

    expect(result).to.include({ width: 100, height: 300 });
    for (const variant of [result.full, result.thumb]) {
      const metadata = await sharp(variant).metadata();
      expect(metadata.exif).to.equal(undefined);
      expect(metadata.icc).to.equal(undefined);
      expect(metadata.xmp).to.equal(undefined);
      expect(metadata.orientation).to.equal(undefined);
    }
  });

  it("refuses a type it doesn't take", async () => {
    await expectImageError(processImage(await picture(20, 20, "gif"), OPTIONS), "UNSUPPORTED_TYPE");
    await expectImageError(processImage(Buffer.from("<svg></svg>              "), OPTIONS), "UNSUPPORTED_TYPE");
  });

  it("refuses a PNG signature in front of something else", async () => {
    const disguised = Buffer.concat([PNG_SIGNATURE, Buffer.from("<html><script>alert(1)</script></html>")]);
    await expectImageError(processImage(disguised, OPTIONS), "UNREADABLE");
  });

  it("refuses a truncated picture", async () => {
    const png = await picture(400, 400);
    await expectImageError(processImage(png.subarray(0, Math.floor(png.length / 2)), OPTIONS), "UNREADABLE");
  });

  it("refuses a picture over the pixel limit before decoding it", async () => {
    const options = { ...OPTIONS, maxInputPixels: 1_000 };
    await expectImageError(processImage(await picture(50, 50), options), "TOO_MANY_PIXELS");
  });
});
