/**
 * Shared helpers for SKU spreadsheet imports.
 *
 * SKUs are canonicalized to trimmed uppercase text everywhere so the database
 * unique index cannot be bypassed with different casing.
 */

export interface SkuLookupProduct {
  id: string;
  name: string;
  sku: string | null;
}

export interface SkuImportRow {
  [header: string]: unknown;
}

export interface SkuUpdateSourceRow {
  rowNumber: number;
  productId: string | null;
  productName: string;
  currentSku: string | null;
  newSku: string | null;
}

export type SkuMatchMethod = "id" | "sku" | "name" | null;

export interface SkuUpdateMatch {
  productId: string | null;
  productName: string;
  currentSku: string | null;
  matchMethod: SkuMatchMethod;
  issue: string | null;
}

/** Canonical form used for every SKU written to the database. */
export function normalizeSku(value: unknown): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const normalized = String(value).trim().toUpperCase();
  return normalized.length > 0 ? normalized : null;
}

/**
 * Header lookup that ignores case, spaces, hyphens and underscores, so
 * "SKU Number", "sku_number" and "SKU-No" all resolve to the same field.
 */
export function getRowField(
  row: SkuImportRow,
  aliases: string[],
): unknown | undefined {
  const normalizeHeader = (header: string) =>
    header
      .trim()
      .toLowerCase()
      .replace(/[\s_-]+/g, "");

  const fields = new Map<string, unknown>();
  for (const [header, value] of Object.entries(row)) {
    const key = normalizeHeader(header);
    if (value !== undefined && value !== null && String(value).trim() !== "") {
      fields.set(key, value);
    }
  }

  for (const alias of aliases) {
    const value = fields.get(normalizeHeader(alias));
    if (value !== undefined) return value;
  }
  return undefined;
}

const CREATE_SKU_ALIASES = [
  "sku",
  "skunumber",
  "skuno",
  "productsku",
  "productscode",
];

const NEW_SKU_ALIASES = [
  "newsku",
  "skunumber",
  "skuno",
  "updatedsku",
  "updatesku",
  "replacementsku",
];

const CURRENT_SKU_ALIASES = ["currentsku", "oldsku", "existingsku", "sku"];

const PRODUCT_ID_ALIASES = ["id", "productid", "productuuid", "productcode"];

const PRODUCT_NAME_ALIASES = ["name", "productname", "product", "title"];

/** SKU used when creating a new product. */
export function extractCreateSku(row: SkuImportRow): string | null {
  return normalizeSku(getRowField(row, CREATE_SKU_ALIASES));
}

/**
 * Read a row intended for the "Update SKUs" flow.
 *
 * Accepts either a `new_sku` / `SKU Number` / `SKU No` column, or a plain
 * `sku` column when no explicit "new" header exists. A `current_sku` /
 * `old_sku` column (or the exported `sku` column) is used for matching only.
 */
export function extractSkuUpdateRow(
  row: SkuImportRow,
  rowNumber: number,
): SkuUpdateSourceRow {
  const explicitNewSku = getRowField(row, NEW_SKU_ALIASES);
  const hasExplicitNewSku = explicitNewSku !== undefined;

  // Without an explicit "new SKU" header, a plain `sku` column is the target
  // value. With one, `sku` / `current_sku` becomes the matching key instead.
  const newSkuValue = hasExplicitNewSku
    ? explicitNewSku
    : getRowField(row, CREATE_SKU_ALIASES);
  const currentSkuField = hasExplicitNewSku
    ? getRowField(row, CURRENT_SKU_ALIASES)
    : undefined;

  const idField = getRowField(row, PRODUCT_ID_ALIASES);
  const nameField = getRowField(row, PRODUCT_NAME_ALIASES);

  return {
    rowNumber,
    productId: idField ? String(idField).trim() : null,
    productName: nameField ? String(nameField).trim() : "",
    currentSku: normalizeSku(currentSkuField),
    newSku: normalizeSku(newSkuValue),
  };
}

/**
 * Match an uploaded row to an existing product:
 * 1. exact product id
 * 2. current SKU
 * 3. unique, case-insensitive product name
 */
export function matchSkuUpdateRow(
  row: SkuUpdateSourceRow,
  products: SkuLookupProduct[],
): SkuUpdateMatch {
  const base = {
    productName: row.productName,
    currentSku: row.currentSku,
  };

  if (row.productId) {
    const byId = products.find(
      (product) => product.id.toLowerCase() === row.productId!.toLowerCase(),
    );
    if (byId) {
      return {
        ...base,
        productId: byId.id,
        productName: row.productName || byId.name,
        currentSku: byId.sku,
        matchMethod: "id",
        issue: null,
      };
    }
  }

  if (row.currentSku) {
    const normalizedCurrentSku = normalizeSku(row.currentSku);
    const bySku = products.find(
      (product) =>
        product.sku !== null &&
        normalizeSku(product.sku) === normalizedCurrentSku,
    );
    if (bySku) {
      return {
        ...base,
        productId: bySku.id,
        productName: row.productName || bySku.name,
        currentSku: bySku.sku,
        matchMethod: "sku",
        issue: null,
      };
    }
  }

  if (row.productName) {
    const nameMatches = products.filter(
      (product) =>
        product.name.trim().toLowerCase() ===
        row.productName.trim().toLowerCase(),
    );
    if (nameMatches.length === 1) {
      return {
        ...base,
        productId: nameMatches[0].id,
        currentSku: nameMatches[0].sku,
        matchMethod: "name",
        issue: null,
      };
    }
    if (nameMatches.length > 1) {
      return {
        ...base,
        productId: null,
        matchMethod: null,
        issue: `Product name matches ${nameMatches.length} products - use an ID or current SKU`,
      };
    }
  }

  return {
    ...base,
    productId: null,
    matchMethod: null,
    issue: "No matching product found",
  };
}
