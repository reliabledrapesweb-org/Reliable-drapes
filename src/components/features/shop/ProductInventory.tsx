export function ProductInventory({ product }: { product: { customer_sku?: string | null } }) {
  const sku = product.customer_sku?.trim();
  if (!sku) return null;

  return (
    <p className="min-w-0 text-xs text-gray-600">
      SKU <span className="font-mono font-medium text-gray-800 [overflow-wrap:anywhere]">{sku}</span>
    </p>
  );
}
