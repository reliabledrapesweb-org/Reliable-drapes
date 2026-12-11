"use server";

import { revalidatePath } from "next/cache";
import { verifyAdmin } from "@/lib/utils/admin-auth";
import { revalidateOrderPaths } from "@/lib/payments/order-cache";
import { z } from "zod";
import { createNotification } from "@/lib/actions/notifications";
import { validateCouponAction } from "@/lib/actions/coupons";
import { getAdminSupabase } from "@/lib/supabase/admin";
import { supabaseServer } from "@/lib/supabase/server";

const SHIPPING_FREE_THRESHOLD = 5000;
const DEFAULT_SHIPPING_FEE = 50;
const DEFAULT_CURRENCY = "INR";

const pendingOrderSchema = z.object({
  items: z
    .array(
      z.object({
        product_id: z.string().uuid("Invalid product ID"),
        quantity: z.number().int().min(1, "Quantity must be at least 1"),
      }),
    )
    .min(1, "At least one item is required"),
});

const legacyCreateOrderSchema = z.object({
  total: z.number().nonnegative("Total must be non-negative").optional(),
  items: z
    .array(
      z.object({
        product_id: z.string().uuid("Invalid product ID"),
        quantity: z.number().int().min(1, "Quantity must be at least 1"),
        price: z.number().nonnegative().optional(),
      }),
    )
    .optional()
    .default([]),
});

type PricedOrderItem = {
  product_id: string;
  quantity: number;
  price_snapshot: number;
};

async function getAuthenticatedUser() {
  const supabase = await supabaseServer();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    return { error: "Authorization required", details: error?.message };
  }

  return { userId: user.id };
}

async function calculateOrderPricing(
  items: PricedOrderItem[],
  discount: number = 0,
) {
  const uniqueProductIds = [...new Set(items.map((item) => item.product_id))];

  const productInfoMap = new Map<
    string,
    {
      name: string;
      price: number;
      stock_quantity: number | null;
      is_sold_out: boolean;
    }
  >();

  const admin = getAdminSupabase();
  const { data: products, error } = await admin
    .from("products")
    .select("id, name, price, stock_quantity, is_sold_out")
    .in("id", uniqueProductIds);

  if (error) {
    return {
      success: false as const,
      error: "Failed to fetch products for pricing",
      details: error.message,
    };
  }

  for (const product of products || []) {
    productInfoMap.set(product.id, {
      name: product.name,
      price: Number(product.price ?? 0),
      stock_quantity:
        product.stock_quantity === null || product.stock_quantity === undefined
          ? null
          : Number(product.stock_quantity),
      is_sold_out: Boolean(product.is_sold_out),
    });
  }

  const missingProducts = uniqueProductIds.filter(
    (id) => !productInfoMap.has(id),
  );
  if (missingProducts.length > 0) {
    return {
      success: false as const,
      error: "Some products are no longer available",
      details: { missingProducts },
    };
  }

  // Quantity is aggregated per product because the same product can appear in
  // multiple cart lines (for example, different variants).
  const requestedQuantity = new Map<string, number>();
  for (const item of items) {
    requestedQuantity.set(
      item.product_id,
      (requestedQuantity.get(item.product_id) ?? 0) + item.quantity,
    );
  }

  const unavailableProducts: string[] = [];
  for (const [productId, quantity] of requestedQuantity) {
    const info = productInfoMap.get(productId);
    if (!info) continue;

    if (info.is_sold_out) {
      unavailableProducts.push(`${info.name} is sold out`);
      continue;
    }

    if (info.stock_quantity !== null && quantity > info.stock_quantity) {
      unavailableProducts.push(
        info.stock_quantity <= 0
          ? `${info.name} is sold out`
          : `Only ${info.stock_quantity} left of ${info.name}`,
      );
    }
  }

  if (unavailableProducts.length > 0) {
    return {
      success: false as const,
      error: `Some items are unavailable: ${unavailableProducts.join("; ")}. Please update your cart.`,
      details: { unavailableProducts },
    };
  }

  const pricedItems: PricedOrderItem[] = items.map((item) => ({
    product_id: item.product_id,
    quantity: item.quantity,
    price_snapshot: productInfoMap.get(item.product_id)?.price ?? 0,
  }));

  const subtotal = pricedItems.reduce(
    (sum, item) => sum + item.price_snapshot * item.quantity,
    0,
  );
  const shipping =
    subtotal > SHIPPING_FREE_THRESHOLD ? 0 : DEFAULT_SHIPPING_FEE;
  const total = subtotal - discount + shipping;

  return {
    success: true as const,
    pricing: {
      subtotal,
      discount,
      shipping,
      total,
      currency: DEFAULT_CURRENCY,
      pricedItems,
    },
  };
}

export async function createPendingOrderAction(data: {
  items: Array<{ product_id: string; quantity: number }>;
  coupon_code?: string;
}) {
  const auth = await getAuthenticatedUser();
  if ("error" in auth) {
    return { success: false, ...auth };
  }

  const parsed = pendingOrderSchema.safeParse(data);
  if (!parsed.success) {
    return {
      success: false,
      error: "Invalid order payload",
      details: parsed.error.flatten(),
    };
  }

  let couponDiscount = 0;
  let validatedCouponCode: string | null = null;

  if (data.coupon_code) {
    const itemsForPricing = parsed.data.items.map((item) => ({
      product_id: item.product_id,
      quantity: item.quantity,
      price_snapshot: 0,
    }));
    const prePricingResult = await calculateOrderPricing(itemsForPricing);
    if (!prePricingResult.success) {
      return prePricingResult;
    }

    const couponResult = await validateCouponAction(
      data.coupon_code,
      prePricingResult.pricing.subtotal,
    );
    if (!couponResult.success) {
      return { success: false, error: couponResult.error };
    }
    couponDiscount = couponResult.data.calculated_discount;
    validatedCouponCode = couponResult.data.code;
  }

  const pricingResult = await calculateOrderPricing(
    parsed.data.items.map((item) => ({
      product_id: item.product_id,
      quantity: item.quantity,
      price_snapshot: 0,
    })),
    couponDiscount,
  );

  if (!pricingResult.success) {
    return pricingResult;
  }

  const { pricing } = pricingResult;
  const admin = getAdminSupabase();

  const { data: orderJson, error: rpcErr } = await admin.rpc(
    "create_order_with_items",
    {
      p_user_id: auth.userId,
      p_status: "pending",
      p_total: pricing.total,
      p_coupon_code: validatedCouponCode,
      p_discount_amount: couponDiscount,
      p_payment_provider: "razorpay",
      p_payment_status: "created",
      p_payment_amount: pricing.total,
      p_payment_currency: pricing.currency,
      p_payment_metadata: {
        subtotal: pricing.subtotal,
        discount: pricing.discount,
        shipping: pricing.shipping,
      },
      p_items: pricing.pricedItems.map((item) => ({
        product_id: item.product_id,
        quantity: item.quantity,
        price_snapshot: item.price_snapshot,
      })),
    },
  );

  if (rpcErr || !orderJson?.id) {
    return {
      success: false,
      error: "Failed to create order",
      details: rpcErr?.message,
    };
  }

  revalidateOrderPaths(orderJson.id);

  return {
    success: true,
    message: "Pending order created",
    orderId: orderJson.id,
    order: orderJson,
    pricing,
  };
}

// Backward-compatible wrapper for the previous checkout flow.
export async function createOrderAction(data: {
  total: number;
  items?: Array<{ product_id: string; quantity: number; price?: number }>;
}) {
  const parsed = legacyCreateOrderSchema.safeParse(data);
  if (!parsed.success) {
    return {
      success: false,
      error: "Invalid order payload",
      details: parsed.error.flatten(),
    };
  }

  return createPendingOrderAction({
    items: parsed.data.items.map((item) => ({
      product_id: item.product_id,
      quantity: item.quantity,
    })),
  });
}

export async function getOrdersAction() {
  const auth = await getAuthenticatedUser();
  if ("error" in auth) {
    return { success: false, ...auth };
  }

  const supabase = await supabaseServer();

  const { data: orders, error: ordersErr } = await supabase
    .from("orders")
    .select(
      `
      id, status, total, created_at,
      payment_status, payment_amount, payment_currency, payment_id,
      tracking_number, tracking_url, expected_delivery_date, current_location, invoice_url,
      order_items (
        id,
        product_id,
        quantity,
        price_snapshot,
        product: products (
          name,
          image_url
        )
      )
    `,
    )
    .eq("user_id", auth.userId)
    .order("created_at", { ascending: false });

  if (ordersErr) {
    return {
      success: false,
      error: "Failed to fetch orders",
      details: ordersErr.message,
    };
  }

  return {
    success: true,
    orders: orders ?? [],
    userId: auth.userId,
  };
}

export async function getAdminOrdersAction(
  page: number = 1,
  limit: number = 10,
  status?: string,
) {
  try {
    await verifyAdmin();
  } catch {
    return { success: false, error: "Admin access required" };
  }

  const admin = getAdminSupabase();
  const offset = (page - 1) * limit;

  let ordersQuery = admin
    .from("orders")
    .select("*", { count: "exact" })
    .order("created_at", { ascending: false })
    .range(offset, offset + limit - 1);

  if (status && status !== "all") {
    ordersQuery = ordersQuery.eq("status", status);
  }

  const { data: ordersData, count, error: ordersError } = await ordersQuery;

  if (ordersError) {
    return { success: false, error: ordersError.message };
  }

  if (!ordersData || ordersData.length === 0) {
    return {
      success: true,
      orders: [],
      total: count || 0,
      page,
      limit,
    };
  }

  const orderIds = ordersData.map((o) => o.id);
  const { data: orderItems } = await admin
    .from("order_items")
    .select(
      `
      id,
      order_id,
      quantity,
      price_snapshot,
      product_id,
      products (name, image_url)
    `,
    )
    .in("order_id", orderIds);

  const userIds = [
    ...new Set(ordersData.map((o) => o.user_id).filter(Boolean)),
  ];
  const { data: profiles } = await admin
    .from("profiles")
    .select("id, full_name, city, address_line1")
    .in("id", userIds);

  const ordersWithDetails = ordersData.map((order) => {
    const items = (orderItems || [])
      .filter((item: { order_id: string }) => item.order_id === order.id)
      .map(
        (item: {
          order_id: string;
          products?: unknown;
          [key: string]: unknown;
        }) => ({
          ...item,
          product: item.products,
        }),
      );
    const userProfile = profiles?.find((p) => p.id === order.user_id);
    return {
      ...order,
      order_items: items,
      user: userProfile
        ? {
            full_name: userProfile.full_name,
            city: userProfile.city,
            address_line1: userProfile.address_line1,
          }
        : null,
    };
  });

  return {
    success: true,
    orders: ordersWithDetails,
    total: count || 0,
    page,
    limit,
  };
}

export async function getOrderByIdAction(orderId: string) {
  try {
    await verifyAdmin();
  } catch {
    return { success: false, error: "Admin access required" };
  }

  const admin = getAdminSupabase();

  const { data: order, error } = await admin
    .from("orders")
    .select(
      `
            *,
            order_items (
                *,
                product: products(name, image_url, price)
            )
        `,
    )
    .eq("id", orderId)
    .single();

  if (error) {
    return { success: false, error: error.message };
  }

  const { data: profile } = await admin
    .from("profiles")
    .select("full_name, phone, address_line1, city, country")
    .eq("id", order.user_id)
    .single();

  return {
    success: true,
    order: {
      ...order,
      user: profile || {
        full_name: "Guest",
        phone: "N/A",
        address_line1: "N/A",
        city: "N/A",
        country: "N/A",
      },
    },
  };
}

export async function updateOrderStatusAction(orderId: string, status: string) {
  try {
    await verifyAdmin();
  } catch {
    return { success: false, error: "Admin access required" };
  }

  const admin = getAdminSupabase();

  const { data: updated, error } = await admin
    .from("orders")
    .update({ status })
    .eq("id", orderId)
    .select()
    .single();

  if (error) {
    return { success: false, error: error.message };
  }

  await createNotification({
    user_id: updated.user_id,
    title: "Order Status Updated",
    message: `Your order #${orderId.slice(0, 8)} is now ${status}.`,
    type: "info",
    link: `/profile?tab=orders`,
  });

  revalidatePath("/admin/orders");
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/profile/orders");

  return { success: true, order: updated };
}

export async function getRecentOrdersAction(limit: number = 5) {
  try {
    await verifyAdmin();
  } catch {
    return { success: false, error: "Admin access required" };
  }

  const admin = getAdminSupabase();

  const { data: orders, error } = await admin
    .from("orders")
    .select(
      `
            id,
            status,
            total,
            payment_status,
            created_at,
            user: profiles(full_name)
        `,
    )
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) {
    return { success: false, error: error.message };
  }

  return { success: true, orders: orders || [] };
}

export async function updateOrderTrackingAction(
  orderId: string,
  data: {
    tracking_number?: string;
    tracking_url?: string;
    expected_delivery_date?: string;
    current_location?: string;
    invoice_url?: string;
  },
) {
  try {
    await verifyAdmin();
  } catch {
    return { success: false, error: "Admin access required" };
  }

  const admin = getAdminSupabase();

  const { data: updated, error } = await admin
    .from("orders")
    .update(data)
    .eq("id", orderId)
    .select()
    .single();

  if (error) {
    return { success: false, error: error.message };
  }

  if (data.tracking_number || data.expected_delivery_date) {
    await createNotification({
      user_id: updated.user_id,
      title: "Order Tracking Updated",
      message: `Tracking information for your order #${orderId.slice(0, 8)} has been updated.`,
      type: "info",
      link: `/profile?tab=orders`,
    });
  }

  revalidatePath("/admin/orders");
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/profile/orders");

  return { success: true, order: updated };
}
