CREATE OR REPLACE FUNCTION public.capture_paid_order(target_order uuid, provider_order text,
  provider_payment text, signature text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  item public.orders%ROWTYPE;
  first_capture boolean;
BEGIN
  SELECT * INTO STRICT item FROM public.orders WHERE id = target_order FOR UPDATE;
  IF provider_order IS NULL OR provider_payment IS NULL OR item.payment_order_id IS DISTINCT FROM provider_order THEN
    RAISE EXCEPTION 'Payment order mismatch';
  END IF;
  IF item.payment_status = 'refunded' OR
     (item.payment_status = 'captured' AND item.payment_id IS DISTINCT FROM provider_payment) THEN
    RAISE EXCEPTION 'Payment conflicts with recorded settlement';
  END IF;
  first_capture := item.payment_status IS DISTINCT FROM 'captured';
  IF first_capture THEN
    UPDATE public.orders SET status = CASE WHEN status = 'pending' THEN 'processing' ELSE status END,
      payment_status = 'captured', payment_id = provider_payment, payment_signature = signature,
      payment_error_code = NULL, payment_error_description = NULL, payment_captured_at = now()
      WHERE id = target_order;
    UPDATE public.coupons SET current_uses = coalesce(current_uses, 0) + 1 WHERE code = item.coupon_code;
  END IF;
  PERFORM public.apply_paid_order_stock(target_order);
  SELECT * INTO STRICT item FROM public.orders WHERE id = target_order;
  RETURN jsonb_build_object('order', to_jsonb(item), 'first_capture', first_capture);
END;
$$;
REVOKE ALL ON FUNCTION public.capture_paid_order(uuid,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.capture_paid_order(uuid,text,text,text) TO service_role;
