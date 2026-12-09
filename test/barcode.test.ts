// الباركود: خانة التحقق، GS1-128، المسح، محتوى الملصقات، ورسم الرمزيات الأربع.
import { describe, expect, it } from "vitest";
import { GS, buildGs1, parseGs1 } from "../src/core/barcode/gs1";
import { completeEan13, gtinCheckDigit, isValidGtin, toGtin14, validateBarcode } from "../src/core/barcode/gtin";
import { locationLabel, variantCode, variantLabel, type LabelOptions } from "../src/core/barcode/labels";
import { resolveScan, type ScanLocation, type ScanVariant } from "../src/core/barcode/scan";
import { renderBarcodeSvg } from "../src/server/barcode-svg";

describe("GTIN", () => {
  it("computes and validates check digits", () => {
    expect(gtinCheckDigit("590123412345")).toBe(7);
    expect(completeEan13("590123412345")).toBe("5901234123457");
    expect(isValidGtin("5901234123457")).toBe(true);
    expect(isValidGtin("5901234123458")).toBe(false);
    expect(isValidGtin("96385074")).toBe(true); // EAN-8
    expect(isValidGtin("036000291452")).toBe(true); // UPC-A
    expect(toGtin14("5901234123457")).toBe("05901234123457");
  });

  it("validates barcodes before saving", () => {
    expect(validateBarcode("5901234123457")).toMatchObject({ ok: true, kind: "gtin" });
    expect(validateBarcode("5901234123458")).toMatchObject({ ok: false });
    expect(validateBarcode("INT-0001")).toMatchObject({ ok: true, kind: "internal" });
    expect(validateBarcode("باركود")).toMatchObject({ ok: false });
  });
});

describe("GS1-128", () => {
  it("builds the element string with fixed-length AIs first", () => {
    expect(buildGs1({ gtin: "5901234123457", lotCode: "L42", expiresOn: "2027-06-30" })).toEqual({
      text: "(01)05901234123457(17)270630(10)L42",
    });
    expect(buildGs1({ gtin: "INT-1" })).toHaveProperty("error");
    expect(buildGs1({ gtin: "5901234123457", expiresOn: "30/06/2027" })).toHaveProperty("error");
  });

  it("parses bracketed and raw scans (with GS separators and ]C1 prefix)", () => {
    expect(parseGs1("(01)05901234123457(17)270630(10)L42")).toEqual({
      gtin: "05901234123457",
      expiresOn: "2027-06-30",
      lotCode: "L42",
    });
    expect(parseGs1(`]C10105901234123457${"10"}LOT-9${GS}17270600`)).toEqual({
      gtin: "05901234123457",
      lotCode: "LOT-9",
      expiresOn: "2027-06-30", // يوم 00 = آخر يوم في الشهر
    });
    expect(parseGs1("5901234123457")).toBeNull(); // EAN-13 عادي ليس GS1-128
    expect(parseGs1("(01)05901234123458")).toBeNull(); // خانة تحقق خاطئة
  });
});

describe("resolveScan", () => {
  const variants: ScanVariant[] = [
    { id: "v1", sku: "HAM-1", barcode: "5901234123457", label: "مطرقة" },
    { id: "v2", sku: "SD-1", barcode: null, label: "مفك" },
    { id: "v3", sku: "UPC-1", barcode: "036000291452", label: "UPC" },
  ];
  const locations: ScanLocation[] = [{ id: "l1", code: "A-01", path: "WH1/A-01" }];
  const data = { variants, locations };

  it("matches EAN, SKU, internal QR, and location codes", () => {
    expect(resolveScan("5901234123457", data)).toMatchObject({ type: "variant", variant: { id: "v1" } });
    expect(resolveScan("]E05901234123457", data)).toMatchObject({ type: "variant", variant: { id: "v1" } });
    expect(resolveScan("0036000291452", data)).toMatchObject({ type: "variant", variant: { id: "v3" } }); // UPC كـ EAN-13
    expect(resolveScan("sd-1", data)).toMatchObject({ type: "variant", variant: { id: "v2" } });
    expect(resolveScan("wh:v:SD-1", data)).toMatchObject({ type: "variant", variant: { id: "v2" } });
    expect(resolveScan("wh:l:a-01", data)).toMatchObject({ type: "location", location: { id: "l1" } });
    expect(resolveScan("A-01", data)).toMatchObject({ type: "location", location: { id: "l1" } });
    expect(resolveScan("nope", data)).toEqual({ type: "unknown", code: "nope" });
  });

  it("extracts lot and expiry from GS1-128 scans", () => {
    expect(resolveScan("(01)05901234123457(17)270630(10)L42", data)).toEqual({
      type: "variant",
      variant: variants[0],
      lotCode: "L42",
      expiresOn: "2027-06-30",
      serialNumber: undefined,
    });
  });
});

describe("labels", () => {
  const opts: LabelOptions = { symbology: "auto", showName: true, showPrice: true, showAttributes: true };
  const withEan = { id: "v1", sku: "HAM-1", barcode: "5901234123457", name: "مطرقة", price: "12.5", attributesText: "المقاس: M" };
  const internal = { ...withEan, id: "v2", sku: "SD-1", barcode: null };

  it("picks EAN-13 for retail barcodes and Code 128 for internal ones", () => {
    expect(variantCode(withEan, opts)).toMatchObject({ symbology: "ean13", data: "5901234123457" });
    expect(variantCode(internal, opts)).toMatchObject({ symbology: "code128", data: "SD-1" });
    expect(variantCode(internal, { ...opts, symbology: "qrcode" })).toMatchObject({ symbology: "qrcode", data: "wh:v:SD-1" });
    expect(variantCode(internal, { ...opts, symbology: "gs1-128", lotCode: "L1" })).toMatchObject({ ok: false });
  });

  it("builds label text and location labels", () => {
    expect(variantLabel(withEan, opts)).toMatchObject({ title: "مطرقة", price: "12.50", subtitle: "المقاس: M" });
    expect(variantLabel(withEan, { ...opts, showName: false, showPrice: false })).toMatchObject({ title: "HAM-1", price: null });
    expect(locationLabel({ id: "l1", code: "A-01", path: "WH1/A-01", name: "رف" }, opts).code).toMatchObject({
      symbology: "qrcode",
      data: "wh:l:A-01",
    });
  });

  it("renders every symbology to a path-only SVG", () => {
    const codes = [
      variantCode(withEan, opts),
      variantCode(internal, opts),
      variantCode(internal, { ...opts, symbology: "qrcode" }),
      variantCode(withEan, { ...opts, symbology: "gs1-128", lotCode: "L42", expiresOn: "2027-06-30" }),
    ];
    for (const code of codes) {
      const svg = renderBarcodeSvg(code);
      expect(svg, JSON.stringify(code)).toMatch(/^<svg[\s\S]*<\/svg>\s*$/);
      expect(svg).not.toMatch(/<script|<text/i);
    }
    expect(renderBarcodeSvg({ ok: false, error: "x" })).toBeNull();
  });
});
