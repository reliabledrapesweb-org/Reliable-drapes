import { revalidatePath } from "next/cache";

export function revalidateOrderPaths(orderId: string) {
  revalidatePath("/cart");
  revalidatePath("/profile?tab=orders");
  revalidatePath("/profile/orders");
  revalidatePath("/admin/orders");
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/admin");
}
