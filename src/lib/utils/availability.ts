/**
 * Product availability helpers.
 *
 * One source of truth for "is this product sold out?" so the admin panel,
 * storefront cards, product detail page, cart, and checkout all agree.
 *
 * Rules:
 *   - `is_sold_out` is a manual override and always wins.
 *   - `stock_quantity` is optional. `null` / `undefined` means "not tracked".
 *   - Tracked stock at or below zero is sold out.
 */

export const LOW_STOCK_THRESHOLD = 5;

export interface StockLike {
  stock_quantity?: number | null;
  is_sold_out?: boolean | null;
}

export type StockStatus = "untracked" | "in_stock" | "low_stock" | "sold_out";

export function isStockTracked(product: StockLike | null | undefined): boolean {
  return (
    product?.stock_quantity !== null && product?.stock_quantity !== undefined
  );
}

export function isProductSoldOut(
  product: StockLike | null | undefined,
): boolean {
  if (!product) return false;
  if (product.is_sold_out) return true;
  return isStockTracked(product) && Number(product.stock_quantity) <= 0;
}

export function canPurchase(product: StockLike | null | undefined): boolean {
  return !isProductSoldOut(product);
}

export function getAvailableStock(
  product: StockLike | null | undefined,
): number | null {
  if (!isStockTracked(product)) return null;
  return Math.max(0, Number(product?.stock_quantity));
}

export function getStockStatus(
  product: StockLike | null | undefined,
): StockStatus {
  if (isProductSoldOut(product)) return "sold_out";
  if (!isStockTracked(product)) return "untracked";

  const stock = getAvailableStock(product) ?? 0;
  return stock <= LOW_STOCK_THRESHOLD ? "low_stock" : "in_stock";
}

/**
 * Short, customer-facing label. Returns `null` when the product is plainly
 * available (no badge needed).
 */
export function getStockLabel(
  product: StockLike | null | undefined,
): string | null {
  const status = getStockStatus(product);
  if (status === "sold_out") return "Sold Out";
  if (status === "low_stock") {
    const stock = getAvailableStock(product) ?? 0;
    return stock === 1 ? "Only 1 left" : `Only ${stock} left`;
  }
  return null;
}

/**
 * Maximum quantity a customer may select, or `null` when unlimited/untracked.
 */
export function getMaxPurchasableQuantity(
  product: StockLike | null | undefined,
): number | null {
  if (isProductSoldOut(product)) return 0;
  if (!isStockTracked(product)) return null;
  return getAvailableStock(product);
}
