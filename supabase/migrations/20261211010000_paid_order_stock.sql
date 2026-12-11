REVOKE ALL ON FUNCTION public.decrement_product_stock(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.decrement_product_stock(jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.apply_paid_order_stock(order_id_to_apply uuid)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  UPDATE public.orders SET stock_decremented_at = now()
    WHERE id = order_id_to_apply AND payment_status = 'captured' AND stock_decremented_at IS NULL;
  IF FOUND THEN
    UPDATE public.products p SET stock_quantity = greatest(p.stock_quantity - i.quantity, 0)
      FROM (SELECT product_id, sum(quantity) AS quantity FROM public.order_items
            WHERE order_id = order_id_to_apply GROUP BY product_id) i
      WHERE p.id = i.product_id AND p.stock_quantity IS NOT NULL;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.apply_paid_order_stock(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_paid_order_stock(uuid) TO service_role;
