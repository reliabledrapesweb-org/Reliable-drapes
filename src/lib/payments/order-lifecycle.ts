import "server-only";
import { revalidateOrderPaths } from "./order-cache";
import { revalidatePath } from "next/cache";
import { getAdminSupabase } from "@/lib/supabase/admin";
import { createNotification } from "@/lib/actions/notifications";

async function createOrderNotifications(orderId: string, userId: string) {
  await createNotification({
    user_id: userId,
    title: "Order Placed Successfully",
    message: `Your order #${orderId.slice(0, 8)} has been placed successfully.`,
    type: "success",
    link: `/profile?tab=orders`,
  });

  try {
    const admin = getAdminSupabase();
    const { data: adminUsers } = await admin
      .from("profiles")
      .select("id")
      .eq("role", "admin");

    if (adminUsers && adminUsers.length > 0) {
      await Promise.all(
        adminUsers.map((adminUser) =>
          createNotification({
            user_id: adminUser.id,
            title: "New Paid Order Received",
            message: `Order #${orderId.slice(0, 8)} has been paid and requires processing.`,
            type: "info",
            link: `/admin/orders`,
          }),
        ),
      );
    }
  } catch {
    // Keep payment/order flow resilient to notification issues.
  }
}

export async function finalizePaidOrderAction(data: {
  orderId: string;
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature?: string | null;
}) {
  const admin = getAdminSupabase();

  const { data: capture, error } = await admin.rpc("capture_paid_order", {
    target_order: data.orderId,
    provider_order: data.razorpay_order_id,
    provider_payment: data.razorpay_payment_id,
    signature: data.razorpay_signature ?? null,
  });
  if (error || !capture) {
    return { success: false, error: "Could not capture order", details: error?.message };
  }

  if (capture.first_capture && capture.order.user_id) {
    await createOrderNotifications(data.orderId, capture.order.user_id);
  }
  revalidatePath("/shop");
  revalidatePath("/admin/products");
  revalidateOrderPaths(data.orderId);

  return {
    success: true,
    order: capture.order,
  };
}

export async function markOrderPaymentFailedAction(data: {
  orderId: string;
  payment_order_id?: string | null;
  payment_id?: string | null;
  error_code?: string | null;
  error_description?: string | null;
}) {
  const admin = getAdminSupabase();

  const { data: updated, error } = await admin
    .from("orders")
    .update({
      payment_status: "failed",
      payment_id: data.payment_id ?? null,
      payment_error_code: data.error_code ?? null,
      payment_error_description: data.error_description ?? null,
    })
    .eq("id", data.orderId)
    .in("payment_status", ["created", "authorized", "failed"])
    .select()
    .maybeSingle();

  if (error) {
    return {
      success: false,
      error: "Failed to update failed payment state",
      details: error.message,
    };
  }

  revalidateOrderPaths(data.orderId);
  return { success: true, order: updated };
}

export async function recordPaymentEventAction(data: {
  order_id?: string | null;
  provider: string;
  event_type: string;
  provider_event_id?: string | null;
  payload: Record<string, unknown>;
}) {
  const admin = getAdminSupabase();

  const { error } = await admin.from("payment_events").insert({
    order_id: data.order_id ?? null,
    provider: data.provider,
    event_type: data.event_type,
    provider_event_id: data.provider_event_id ?? null,
    payload: data.payload,
  });

  // Ignore duplicate provider_event_id writes (idempotency).
  if (error && error.code !== "23505") {
    return {
      success: false,
      error: "Failed to record payment event",
      details: error.message,
    };
  }

  return { success: true };
}
