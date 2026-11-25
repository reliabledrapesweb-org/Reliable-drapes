import { describe, expect, test } from "vitest";
import {
  canPurchase,
  getAvailableStock,
  getMaxPurchasableQuantity,
  getStockLabel,
  getStockStatus,
  isProductSoldOut,
  isStockTracked,
} from "./availability";

describe("product availability", () => {
  describe("isProductSoldOut", () => {
    test("treats untracked products as available", () => {
      expect(isProductSoldOut({})).toBe(false);
      expect(isProductSoldOut({ stock_quantity: null })).toBe(false);
      expect(isProductSoldOut(undefined)).toBe(false);
    });

    test("respects the manual sold-out override", () => {
      expect(isProductSoldOut({ is_sold_out: true })).toBe(true);
      expect(
        isProductSoldOut({ is_sold_out: true, stock_quantity: 10 }),
      ).toBe(true);
    });

    test("is sold out when tracked stock reaches zero", () => {
      expect(isProductSoldOut({ stock_quantity: 0 })).toBe(true);
      expect(isProductSoldOut({ stock_quantity: -1 })).toBe(true);
    });

    test("is available while tracked stock remains", () => {
      expect(isProductSoldOut({ stock_quantity: 1 })).toBe(false);
      expect(isProductSoldOut({ stock_quantity: 10 })).toBe(false);
    });
  });

  describe("stock helpers", () => {
    test("detects whether stock is tracked", () => {
      expect(isStockTracked({})).toBe(false);
      expect(isStockTracked({ stock_quantity: null })).toBe(false);
      expect(isStockTracked({ stock_quantity: 0 })).toBe(true);
    });

    test("returns non-negative available stock", () => {
      expect(getAvailableStock({ stock_quantity: 7 })).toBe(7);
      expect(getAvailableStock({ stock_quantity: -3 })).toBe(0);
      expect(getAvailableStock({})).toBeNull();
    });

    test("maps status to a label", () => {
      expect(getStockStatus({})).toBe("untracked");
      expect(getStockStatus({ stock_quantity: 20 })).toBe("in_stock");
      expect(getStockStatus({ stock_quantity: 3 })).toBe("low_stock");
      expect(getStockStatus({ stock_quantity: 0 })).toBe("sold_out");
      expect(getStockStatus({ is_sold_out: true, stock_quantity: 20 })).toBe(
        "sold_out",
      );

      expect(getStockLabel({ stock_quantity: 20 })).toBeNull();
      expect(getStockLabel({ stock_quantity: 1 })).toBe("Only 1 left");
      expect(getStockLabel({ stock_quantity: 3 })).toBe("Only 3 left");
      expect(getStockLabel({ stock_quantity: 0 })).toBe("Sold Out");
      expect(getStockLabel({ is_sold_out: true, stock_quantity: 10 })).toBe(
        "Sold Out",
      );
    });

    test("limits purchasable quantity", () => {
      expect(getMaxPurchasableQuantity({})).toBeNull();
      expect(getMaxPurchasableQuantity({ stock_quantity: 4 })).toBe(4);
      expect(getMaxPurchasableQuantity({ stock_quantity: 0 })).toBe(0);
      expect(getMaxPurchasableQuantity({ is_sold_out: true })).toBe(0);
      expect(canPurchase({ stock_quantity: 1 })).toBe(true);
      expect(canPurchase({ stock_quantity: 0 })).toBe(false);
    });
  });
});
