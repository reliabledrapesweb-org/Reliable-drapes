import { describe, expect, test } from "vitest";
import {
  extractCreateSku,
  extractSkuUpdateRow,
  getRowField,
  matchSkuUpdateRow,
  normalizeSku,
  type SkuLookupProduct,
} from "./sku-import";

const products: SkuLookupProduct[] = [
  { id: "p1", name: "Velvet Drape", sku: "VD-101" },
  { id: "p2", name: "Linen Curtain", sku: "LC-202" },
  { id: "p3", name: "Velvet Drape", sku: null },
];

describe("normalizeSku", () => {
  test("canonicalizes text and numbers", () => {
    expect(normalizeSku("  abc-123 ")).toBe("ABC-123");
    expect(normalizeSku(456)).toBe("456");
  });

  test("treats blank and unsupported values as missing", () => {
    expect(normalizeSku("   ")).toBeNull();
    expect(normalizeSku(null)).toBeNull();
    expect(normalizeSku(undefined)).toBeNull();
    expect(normalizeSku({})).toBeNull();
  });
});

describe("getRowField", () => {
  test("accepts case, space, dash and underscore header variants", () => {
    const row = { "SKU Number": " X-1 ", Other: "nope" };
    expect(getRowField(row, ["sku", "sku_number", "sku number"])).toBe(" X-1 ");
  });

  test("skips empty cells and unknown headers", () => {
    expect(getRowField({ sku: "" }, ["sku"])).toBeUndefined();
    expect(getRowField({ foo: "bar" }, ["sku"])).toBeUndefined();
  });
});

describe("create import SKU extraction", () => {
  test("reads all supported SKU headers", () => {
    expect(extractCreateSku({ sku: "a1" })).toBe("A1");
    expect(extractCreateSku({ "SKU Number": "a2" })).toBe("A2");
    expect(extractCreateSku({ SKU_No: "a3" })).toBe("A3");
    expect(extractCreateSku({ name: "No SKU" })).toBeNull();
  });
});

describe("SKU update row extraction", () => {
  test("uses an explicit new-SKU column and the old SKU as the match key", () => {
    const row = extractSkuUpdateRow(
      {
        id: " p1 ",
        name: "Velvet Drape",
        sku: "VD-101",
        "SKU Number": "vd-999",
      },
      2,
    );

    expect(row).toMatchObject({
      rowNumber: 2,
      productId: "p1",
      currentSku: "VD-101",
      newSku: "VD-999",
    });
  });

  test("treats a lone sku column as the new value", () => {
    const row = extractSkuUpdateRow({ id: "p1", sku: "new-sku" }, 3);
    expect(row.newSku).toBe("NEW-SKU");
    expect(row.currentSku).toBeNull();
  });

  test("supports SKU No as the new value header", () => {
    const row = extractSkuUpdateRow(
      { "Product ID": "p2", "SKU No": " lc-303 " },
      4,
    );
    expect(row.newSku).toBe("LC-303");
    expect(row.productId).toBe("p2");
  });
});

describe("matchSkuUpdateRow", () => {
  const makeRow = (
    overrides: Partial<ReturnType<typeof extractSkuUpdateRow>>,
  ) => ({
    rowNumber: 2,
    productId: null,
    productName: "",
    currentSku: null,
    newSku: "X-1",
    ...overrides,
  });

  test("matches by product id first", () => {
    const match = matchSkuUpdateRow(
      makeRow({
        productId: "P2",
        productName: "Wrong Name",
        currentSku: "NOPE",
      }),
      products,
    );
    expect(match).toMatchObject({
      productId: "p2",
      matchMethod: "id",
      currentSku: "LC-202",
      issue: null,
    });
  });

  test("matches by current SKU, case-insensitively", () => {
    const match = matchSkuUpdateRow(
      makeRow({ currentSku: "vd-101" }),
      products,
    );
    expect(match).toMatchObject({ productId: "p1", matchMethod: "sku" });
  });

  test("matches a unique product name", () => {
    const match = matchSkuUpdateRow(
      makeRow({ productName: "Linen Curtain" }),
      products,
    );
    expect(match).toMatchObject({ productId: "p2", matchMethod: "name" });
  });

  test("reports ambiguous and missing matches", () => {
    expect(
      matchSkuUpdateRow(makeRow({ productName: "Velvet Drape" }), products),
    ).toMatchObject({
      productId: null,
      issue: expect.stringContaining("2 products"),
    });
    expect(matchSkuUpdateRow(makeRow({}), products)).toMatchObject({
      productId: null,
      issue: "No matching product found",
    });
  });
});
