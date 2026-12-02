export type Product = { id: string; name: string; price: number; stock: number };

export type OrderStatus = "draft" | "placed" | "cancelled";

export type Order = { id: string; customer: string; status: OrderStatus; total: number };

export type OrderLine = { id: string; orderId: string; productId: string; quantity: number };
