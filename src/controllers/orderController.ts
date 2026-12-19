import { type Request, type Response } from "express";
import { orderSchema } from "../types/types.js";
import { prisma } from "../lib/prisma.js";
import { priceCalculator } from "../lib/priceCalculator.js";
import {
  PAID_OR_COD_FILTER,
  getOrderAnalytics,
  istDayStart,
  istToday,
  parseDateRange,
} from "../lib/orderAnalytics.js";
import { OrderStatus } from "@prisma/client";
import Razorpay from "razorpay";
import crypto from "crypto";

let razorpayInstance: Razorpay | null = null;

function getRazorpay(): Razorpay {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) {
    throw new Error("Razorpay credentials are not configured.");
  }
  if (!razorpayInstance) {
    razorpayInstance = new Razorpay({
      key_id: keyId,
      key_secret: keySecret,
    });
  }
  return razorpayInstance;
}

const ALLOWED_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  [OrderStatus.PENDING]: [
    OrderStatus.ACCEPTED,
    OrderStatus.PREPARING,
    OrderStatus.CANCELLED,
  ],
  [OrderStatus.ACCEPTED]: [OrderStatus.PREPARING, OrderStatus.CANCELLED],
  [OrderStatus.PREPARING]: [
    OrderStatus.OUT_FOR_DELIVERY,
    OrderStatus.CANCELLED,
  ],
  [OrderStatus.OUT_FOR_DELIVERY]: [OrderStatus.DELIVERED],
  [OrderStatus.DELIVERED]: [],
  [OrderStatus.CANCELLED]: [],
};

async function attemptRefundIfPaid(order: {
  id: string;
  paymentMethod: string;
  paymentStatus: string;
  razorpayPaymentId: string | null;
}): Promise<string> {
  if (
    order.paymentMethod === "ONLINE" &&
    order.paymentStatus === "PAID" &&
    order.razorpayPaymentId
  ) {
    try {
      await getRazorpay().payments.refund(order.razorpayPaymentId, {});
      return "REFUNDED";
    } catch (refundErr) {
      console.error("Razorpay refund failed, marking REFUND_PENDING:", refundErr);
      return "REFUND_PENDING";
    }
  }
  return order.paymentStatus;
}

export const placeOrder = async (req: Request, res: Response) => {
  const result = orderSchema.safeParse(req.body);
  if (!result.success) {
    return res.status(400).json({
      message: "Invalid inputs",
      errors: result.error.issues,
    });
  }
  const { restaurantId, items, addressId, paymentMethod } = result.data;
  const userId = req.user?.userId;
  if (!userId) {
    return res.status(401).json({ message: "Unauthorized" });
  }

  try {
    const {
      subTotal,
      taxAmount,
      deliveryFee,
      discountAmount,
      totalAmount,
      orderItems,
    } = await priceCalculator(restaurantId, items, addressId, userId);

    if (paymentMethod === "COD") {
      const newOrder = await prisma.order.create({
        data: {
          userId,
          restaurantId,
          subTotal,
          discountAmount,
          taxAmount,
          addressId,
          deliveryFee,
          totalAmount,
          paymentMethod: "COD",
          paymentStatus: "COD_PENDING",
          items: {
            create: orderItems,
          },
        },
        include: { items: true },
      });

      return res.status(201).json({
        message: "Order placed successfully",
        order: newOrder,
        paymentDetails: null,
      });
    }

    // Create Razorpay order BEFORE persisting DB order so gateway errors leave no orphan rows
    const razorpayOptions = {
      amount: Math.round(totalAmount * 100),
      currency: "INR",
      receipt: `rcpt_${Date.now()}_${userId.slice(0, 6)}`,
    };

    const razorpayOrder = await getRazorpay().orders.create(razorpayOptions);

    const newOrder = await prisma.order.create({
      data: {
        userId,
        restaurantId,
        subTotal,
        discountAmount,
        taxAmount,
        addressId,
        deliveryFee,
        totalAmount,
        paymentMethod: "ONLINE",
        paymentStatus: "PENDING",
        razorpayOrderId: razorpayOrder.id,
        items: {
          create: orderItems,
        },
      },
      include: { items: true },
    });

    return res.status(201).json({
      message: "Order initialized successfully",
      order: newOrder,
      paymentDetails: {
        razorpayOrderId: razorpayOrder.id,
        amount: razorpayOrder.amount,
        currency: razorpayOrder.currency,
      },
    });
  } catch (error) {
    if (error instanceof Error) {
      return res.status(400).json({ message: error.message });
    }
    return res.status(500).json({ message: "Internal server error" });
  }
};

// @desc    Mark an abandoned/failed online payment order as FAILED/CANCELLED
// @route   POST /api/order/:id/payment-failed
export const markPaymentFailed = async (req: Request, res: Response) => {
  const userId = req.user?.userId;
  const orderId = req.params.id as string;
  if (!userId) return res.status(401).json({ message: "Unauthorized" });

  try {
    const order = await prisma.order.findFirst({
      where: { id: orderId, userId },
    });

    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }

    if (order.paymentMethod !== "ONLINE" || order.paymentStatus === "PAID") {
      return res
        .status(400)
        .json({ message: "Cannot mark this order payment as failed" });
    }

    await prisma.order.update({
      where: { id: order.id },
      data: {
        paymentStatus: "FAILED",
        status: OrderStatus.CANCELLED,
      },
    });

    return res.status(200).json({ success: true, message: "Order marked failed" });
  } catch (error) {
    console.error("Mark Payment Failed Error:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
};

// @desc    Verify Razorpay Payment Signature after frontend checkout
// @route   POST /api/order/verify-payment
export const verifyPayment = async (req: Request, res: Response) => {
  const userId = req.user?.userId;
  if (!userId) return res.status(401).json({ message: "Unauthorized" });

  try {
    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      database_order_id,
    } = req.body;

    if (
      !razorpay_order_id ||
      !razorpay_payment_id ||
      !razorpay_signature ||
      !database_order_id
    ) {
      return res
        .status(400)
        .json({ success: false, message: "Missing payment verification fields" });
    }

    const order = await prisma.order.findFirst({
      where: { id: database_order_id, userId },
    });

    if (!order) {
      return res
        .status(404)
        .json({ success: false, message: "Order not found" });
    }

    if (order.razorpayOrderId !== razorpay_order_id) {
      return res
        .status(400)
        .json({ success: false, message: "Razorpay order ID mismatch" });
    }

    if (order.paymentStatus === "PAID") {
      return res
        .status(200)
        .json({ success: true, message: "Payment already verified" });
    }

    const secret = process.env.RAZORPAY_KEY_SECRET;
    if (!secret) {
      return res
        .status(500)
        .json({ success: false, message: "Razorpay secret not configured" });
    }

    const sign = `${razorpay_order_id}|${razorpay_payment_id}`;
    const expectedSign = crypto
      .createHmac("sha256", secret)
      .update(sign)
      .digest("hex");

    const sigBuffer = Buffer.from(String(razorpay_signature), "utf8");
    const expectedBuffer = Buffer.from(expectedSign, "utf8");

    if (
      sigBuffer.length === expectedBuffer.length &&
      crypto.timingSafeEqual(sigBuffer, expectedBuffer)
    ) {
      await prisma.order.update({
        where: { id: order.id },
        data: {
          paymentStatus: "PAID",
          razorpayPaymentId: razorpay_payment_id,
          status: OrderStatus.PENDING,
        },
      });

      return res
        .status(200)
        .json({ success: true, message: "Payment verified successfully" });
    }

    return res
      .status(400)
      .json({ success: false, message: "Invalid payment signature" });
  } catch (error) {
    console.error("Verify Payment Error:", error);
    return res.status(500).json({ message: "Payment verification failed" });
  }
};

export const orderHistory = async (req: Request, res: Response) => {
  const userId = req.user?.userId;
  if (!userId) {
    return res.status(401).json({ message: "Unauthorized" });
  }

  try {
    const orders = await prisma.order.findMany({
      where: {
        userId,
        ...PAID_OR_COD_FILTER,
      },
      include: { items: true },
      orderBy: { createdAt: "desc" },
    });

    return res.status(200).json({
      orders,
    });
  } catch (error) {
    if (error instanceof Error) {
      return res.status(400).json({ message: error.message });
    }
    return res.status(500).json({ message: "Internal server error" });
  }
};

export const getOrderDetails = async (req: Request, res: Response) => {
  const userId = req.user?.userId;
  const orderId = req.params.id;
  if (!userId) return res.status(401).json({ message: "Unauthorized" });
  if (typeof orderId !== "string") {
    return res.status(400).json({ message: "Invalid order ID" });
  }

  try {
    const orderDetails = await prisma.order.findFirst({
      where: {
        id: orderId,
        userId,
      },
      include: {
        restaurant: { select: { id: true, name: true, imageUrl: true } },
        address: true,
        items: {
          include: {
            menuItem: { select: { name: true, imageUrl: true, isVeg: true } },
          },
        },
      },
    });

    if (!orderDetails) {
      return res.status(404).json({
        message: "Order not found",
      });
    }
    return res.status(200).json({
      orderDetails,
    });
  } catch (error) {
    if (error instanceof Error) {
      return res.status(400).json({ message: error.message });
    }
    return res.status(500).json({ message: "Internal server error" });
  }
};

export const cancelOrder = async (req: Request, res: Response) => {
  const userId = req.user?.userId;
  if (!userId) return res.status(401).json({ message: "Unauthorized" });

  const orderId = req.params.id;
  if (typeof orderId !== "string") {
    return res.status(400).json({ message: "Invalid order ID" });
  }

  try {
    const orderInDB = await prisma.order.findFirst({
      where: { id: orderId, userId },
    });

    if (!orderInDB) {
      return res.status(404).json({ message: "Order not found" });
    }

    if (orderInDB.status === OrderStatus.CANCELLED) {
      return res.status(400).json({ message: "Order already cancelled" });
    }

    if (
      orderInDB.status === OrderStatus.PREPARING ||
      orderInDB.status === OrderStatus.OUT_FOR_DELIVERY ||
      orderInDB.status === OrderStatus.DELIVERED
    ) {
      return res.status(403).json({
        message: `Cannot cancel, order is already ${orderInDB.status
          .toLowerCase()
          .replace(/_/g, " ")}`,
      });
    }

    const nextPaymentStatus = await attemptRefundIfPaid(orderInDB);

    const cancelledOrder = await prisma.order.update({
      where: { id: orderId },
      data: {
        status: OrderStatus.CANCELLED,
        paymentStatus: nextPaymentStatus,
      },
    });

    return res.status(200).json({
      message: "Order cancelled successfully",
      order: cancelledOrder,
    });
  } catch (error) {
    if (error instanceof Error) {
      return res.status(400).json({ message: error.message });
    }
    return res.status(500).json({ message: "Internal server error" });
  }
};

// @desc    Get all orders for a specific restaurant (Owner / Super Admin)
// @route   GET /api/order/restaurant/:restaurantId
export const getRestaurantOrders = async (req: Request, res: Response) => {
  const userId = req.user?.userId;
  const userRole = req.user?.role;
  const restaurantId = req.params.restaurantId as string;

  if (!userId) return res.status(401).json({ message: "Unauthorized" });

  try {
    const restaurant = await prisma.restaurant.findUnique({
      where: { id: restaurantId },
    });

    if (
      !restaurant ||
      (restaurant.ownerId !== userId && userRole !== "SUPER_ADMIN")
    ) {
      return res
        .status(403)
        .json({ message: "You do not own this restaurant" });
    }

    const orders = await prisma.order.findMany({
      where: {
        restaurantId,
        ...PAID_OR_COD_FILTER,
      },
      orderBy: { createdAt: "desc" },
      include: {
        items: {
          include: { menuItem: { select: { name: true } } },
        },
        user: {
          select: { name: true, phone: true },
        },
        address: true,
      },
    });

    return res
      .status(200)
      .json({ success: true, count: orders.length, orders });
  } catch (error) {
    return res
      .status(500)
      .json({ message: "Failed to fetch restaurant orders" });
  }
};

// @desc    Get Today's Orders and Revenue for Dashboard
// @route   GET /api/order/restaurant/:restaurantId/dashboard
export const getDashboardStats = async (req: Request, res: Response) => {
  const userId = req.user?.userId;
  const userRole = req.user?.role;
  const restaurantId = req.params.restaurantId as string;

  if (!userId) return res.status(401).json({ message: "Unauthorized" });

  try {
    const restaurant = await prisma.restaurant.findUnique({
      where: { id: restaurantId },
    });
    if (
      !restaurant ||
      (restaurant.ownerId !== userId && userRole !== "SUPER_ADMIN")
    ) {
      return res
        .status(403)
        .json({ message: "You do not own this restaurant" });
    }

    const startOfToday = istDayStart(istToday());

    const todaysOrders = await prisma.order.findMany({
      where: {
        restaurantId,
        createdAt: { gte: startOfToday },
        ...PAID_OR_COD_FILTER,
      },
      include: {
        user: { select: { name: true } },
        items: { include: { menuItem: { select: { name: true } } } },
        address: true,
      },
      orderBy: { createdAt: "desc" },
    });

    const validOrders = todaysOrders.filter((o) => o.status !== "CANCELLED");
    const todayRevenue = validOrders.reduce(
      (sum, order) => sum + order.totalAmount,
      0
    );

    return res.status(200).json({
      success: true,
      todayOrderCount: todaysOrders.length,
      todayRevenue,
      todaysOrders,
    });
  } catch (error) {
    return res.status(500).json({ message: "Failed to fetch dashboard stats" });
  }
};

// @desc    Sales analytics for a date range (Owner / Super Admin)
// @route   GET /api/order/restaurant/:restaurantId/analytics?from=YYYY-MM-DD&to=YYYY-MM-DD
export const getRestaurantAnalytics = async (req: Request, res: Response) => {
  const userId = req.user?.userId;
  const userRole = req.user?.role;
  const restaurantId = req.params.restaurantId as string;

  if (!userId) return res.status(401).json({ message: "Unauthorized" });

  const range = parseDateRange(req.query.from, req.query.to);
  if (!range) {
    return res.status(400).json({
      message:
        "Invalid date range. Send from and to as YYYY-MM-DD, at most 366 days apart.",
    });
  }

  try {
    const restaurant = await prisma.restaurant.findUnique({
      where: { id: restaurantId },
    });
    if (
      !restaurant ||
      (restaurant.ownerId !== userId && userRole !== "SUPER_ADMIN")
    ) {
      return res
        .status(403)
        .json({ message: "You do not own this restaurant" });
    }

    const analytics = await getOrderAnalytics(range, restaurantId);
    return res.status(200).json({ success: true, ...analytics });
  } catch (error) {
    console.error("Analytics error:", error);
    return res.status(500).json({ message: "Failed to fetch analytics" });
  }
};

// @desc    Update the status of an order (Owner / Super Admin)
// @route   PATCH /api/order/:id/status
export const updateOrderStatus = async (req: Request, res: Response) => {
  const userId = req.user?.userId;
  const userRole = req.user?.role;
  const orderId = req.params.id as string;
  const { status } = req.body;

  if (!userId) return res.status(401).json({ message: "Unauthorized" });

  try {
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: { restaurant: true },
    });

    if (
      !order ||
      (order.restaurant.ownerId !== userId && userRole !== "SUPER_ADMIN")
    ) {
      return res
        .status(403)
        .json({ message: "Order not found or unauthorized" });
    }

    const validStatuses = Object.values(OrderStatus);
    if (!validStatuses.includes(status)) {
      return res.status(400).json({
        message: `Invalid status. Must be one of: ${validStatuses.join(", ")}`,
      });
    }

    if (
      order.paymentMethod === "ONLINE" &&
      order.paymentStatus !== "PAID" &&
      status !== OrderStatus.CANCELLED
    ) {
      return res.status(400).json({
        message: "Cannot advance an order before online payment is completed",
      });
    }

    const allowedNext = ALLOWED_TRANSITIONS[order.status] ?? [];
    if (!allowedNext.includes(status as OrderStatus)) {
      return res.status(400).json({
        message: `Invalid status transition from ${order.status} to ${status}`,
      });
    }

    const nextPaymentStatus =
      status === OrderStatus.CANCELLED
        ? await attemptRefundIfPaid(order)
        : order.paymentStatus;

    const updatedOrder = await prisma.order.update({
      where: { id: orderId },
      data: {
        status,
        paymentStatus: nextPaymentStatus,
      },
    });

    return res.status(200).json({
      message: `Order status updated to ${status}`,
      order: updatedOrder,
    });
  } catch (error) {
    return res.status(500).json({ message: "Failed to update order status" });
  }
};

// @desc    Get paginated orders for the logged-in customer filtered by type
// @route   GET /api/order/customer-order
export const getCustomerOrders = async (req: Request, res: Response) => {
  const userId = req.user?.userId;

  if (!userId) {
    return res.status(401).json({ message: "Unauthorized" });
  }

  try {
    const type =
      (req.query.type as string) === "ongoing" ? "ongoing" : "history";
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 10;
    const skip = (page - 1) * limit;

    const statusQuery =
      type === "ongoing"
        ? { notIn: [OrderStatus.DELIVERED, OrderStatus.CANCELLED] }
        : { in: [OrderStatus.DELIVERED, OrderStatus.CANCELLED] };

    const whereClause = {
      userId,
      status: statusQuery,
      ...PAID_OR_COD_FILTER,
    };

    const dbOrders = await prisma.order.findMany({
      where: whereClause,
      include: {
        restaurant: { select: { name: true } },
        items: {
          include: {
            menuItem: { select: { name: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
    });

    const totalCount = await prisma.order.count({
      where: whereClause,
    });

    const hasMore = skip + dbOrders.length < totalCount;

    const formattedOrders = dbOrders.map((order) => {
      const isOngoing =
        order.status !== OrderStatus.DELIVERED &&
        order.status !== OrderStatus.CANCELLED;

      let statusDisplay = order.status.replace(/_/g, " ");
      statusDisplay =
        statusDisplay.charAt(0) + statusDisplay.slice(1).toLowerCase();

      const itemNamesString = order.items
        .map((item: any) => `${item.quantity}x ${item.menuItem?.name || "Item"}`)
        .join(", ");

      const totalUnitCount = order.items.reduce(
        (sum: number, item: any) => sum + Number(item.quantity || 0),
        0
      );

      return {
        id: `#${order.id.slice(-6).toUpperCase()}`,
        rawId: order.id,
        restaurant: order.restaurant?.name || "Partner Kitchen",
        status: statusDisplay,
        rawStatus: order.status,
        isOngoing,
        total: order.totalAmount,
        paymentMethod: order.paymentMethod,
        paymentStatus: order.paymentStatus,
        items: totalUnitCount || 1,
        itemNames: itemNamesString,
        createdAt: order.createdAt.toISOString(),
        date: new Date(order.createdAt).toLocaleDateString("en-IN", {
          day: "numeric",
          month: "short",
          hour: "2-digit",
          minute: "2-digit",
        }),
      };
    });

    return res.status(200).json({
      success: true,
      orders: formattedOrders,
      hasMore,
    });
  } catch (error) {
    console.error("Fetch Customer Orders Error:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
};

// @desc    Preview real order pricing (Subtotal, Tax, Delivery) before checkout
// @route   POST /api/order/calculate-price
export const calculateOrderPrice = async (req: Request, res: Response) => {
  const result = orderSchema.safeParse(req.body);

  if (!result.success) {
    return res.status(400).json({
      message: "Invalid inputs",
      errors: result.error.issues,
    });
  }

  const { restaurantId, items, addressId } = result.data;
  const userId = req.user?.userId;
  if (!userId) {
    return res.status(401).json({ message: "Unauthorized" });
  }

  try {
    const priceBreakdown = await priceCalculator(
      restaurantId,
      items,
      addressId,
      userId
    );

    return res.status(200).json({
      success: true,
      breakdown: {
        subTotal: priceBreakdown.subTotal,
        taxAmount: priceBreakdown.taxAmount,
        deliveryFee: priceBreakdown.deliveryFee,
        discountAmount: priceBreakdown.discountAmount,
        totalAmount: priceBreakdown.totalAmount,
        distance: priceBreakdown.distance,
      },
    });
  } catch (error) {
    if (error instanceof Error) {
      return res.status(400).json({ message: error.message });
    }
    return res.status(500).json({ message: "Internal server error" });
  }
};
