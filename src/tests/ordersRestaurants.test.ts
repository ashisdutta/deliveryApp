import { jest, describe, it, expect, beforeEach } from "@jest/globals";
import jwt from "jsonwebtoken";
import crypto from "crypto";
import { dispatchRequest } from "./testHelper.js";

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-jwt-secret-for-jest";
process.env.RAZORPAY_KEY_SECRET = "test-razorpay-secret";
process.env.RAZORPAY_KEY_ID = "rzp_test_123";

const mockPrisma = {
  user: {
    findUnique: jest.fn<any>(),
    create: jest.fn<any>(),
    update: jest.fn<any>(),
  },
  address: {
    findFirst: jest.fn<any>(),
    findMany: jest.fn<any>(),
    findUnique: jest.fn<any>(),
    create: jest.fn<any>(),
    update: jest.fn<any>(),
    updateMany: jest.fn<any>(),
  },
  restaurant: {
    findUnique: jest.fn<any>(),
    findFirst: jest.fn<any>(),
    findMany: jest.fn<any>(),
    create: jest.fn<any>(),
    update: jest.fn<any>(),
  },
  menuItem: {
    findMany: jest.fn<any>(),
    findFirst: jest.fn<any>(),
    update: jest.fn<any>(),
    deleteMany: jest.fn<any>(),
  },
  deliverySlab: {
    findMany: jest.fn<any>(),
  },
  order: {
    create: jest.fn<any>(),
    findFirst: jest.fn<any>(),
    findUnique: jest.fn<any>(),
    findMany: jest.fn<any>(),
    count: jest.fn<any>(),
    update: jest.fn<any>(),
    groupBy: jest.fn<any>(),
  },
  $queryRaw: jest.fn<any>(),
  $transaction: jest.fn<any>(async (arg: any) => {
    if (typeof arg === "function") return arg(mockPrisma);
    return Promise.all(arg);
  }),
};

jest.unstable_mockModule("../lib/prisma.js", () => ({
  prisma: mockPrisma,
}));

const { app } = await import("../index.js");

const customerToken = jwt.sign(
  { userId: "cust-1", role: "CUSTOMER" },
  process.env.JWT_SECRET
);
const ownerToken = jwt.sign(
  { userId: "owner-1", role: "RESTAURANT_OWNER" },
  process.env.JWT_SECRET
);
const adminToken = jwt.sign(
  { userId: "admin-1", role: "SUPER_ADMIN" },
  process.env.JWT_SECRET
);

const validRestaurantId = "11111111-1111-4111-8111-111111111111";
const validAddressId = "22222222-2222-4222-8222-222222222222";
const validItemId = "33333333-3333-4333-8333-333333333333";

describe("Orders, Payments, Restaurants & Discovery Fixes", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("GET /api/health returns 200 ok", async () => {
    const res = await dispatchRequest(app, { method: "GET", path: "/api/health" });
    expect(res.statusCode).toBe(200);
    expect(res.body.status).toBe("ok");
  });

  describe("COD Order Placement & Price Guards", () => {
    it("places a COD order without calling Razorpay and persists instructions", async () => {
      mockPrisma.menuItem.findMany.mockResolvedValue([
        { id: validItemId, price: 200 },
      ]);
      mockPrisma.restaurant.findUnique.mockResolvedValue({
        id: validRestaurantId,
        isOpen: true,
        isVerified: true,
        status: "APPROVED",
        address: { latitude: 26.52, longitude: 93.96 },
      });
      mockPrisma.address.findFirst.mockResolvedValue({
        id: validAddressId,
        userId: "cust-1",
        isDeleted: false,
        latitude: 26.525,
        longitude: 93.965,
      });
      mockPrisma.deliverySlab.findMany.mockResolvedValue([
        { minDistance: 0, maxDistance: 5, price: 30 },
      ]);
      mockPrisma.order.create.mockResolvedValue({
        id: "order-cod-1",
        paymentMethod: "COD",
        paymentStatus: "COD_PENDING",
        totalAmount: 240,
        items: [],
      });

      const res = await dispatchRequest(app, {
        method: "POST",
        path: "/api/order/place-order",
        headers: { Authorization: `Bearer ${customerToken}` },
        body: {
          restaurantId: validRestaurantId,
          addressId: validAddressId,
          paymentMethod: "COD",
          items: [
            {
              menuItemId: validItemId,
              quantity: 1,
              instructions: "Less Spicy",
            },
          ],
        },
      });

      expect(res.statusCode).toBe(201);
      expect(res.body.paymentDetails).toBeNull();
      expect(mockPrisma.order.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            paymentMethod: "COD",
            paymentStatus: "COD_PENDING",
            items: {
              create: [
                expect.objectContaining({
                  menuItemId: validItemId,
                  instructions: "Less Spicy",
                }),
              ],
            },
          }),
        })
      );
    });

    it("rejects ordering from a closed restaurant", async () => {
      mockPrisma.menuItem.findMany.mockResolvedValue([
        { id: validItemId, price: 200 },
      ]);
      mockPrisma.restaurant.findUnique.mockResolvedValue({
        id: validRestaurantId,
        isOpen: false,
        isVerified: true,
        status: "APPROVED",
        address: { latitude: 26.52, longitude: 93.96 },
      });
      mockPrisma.address.findFirst.mockResolvedValue({
        id: validAddressId,
        latitude: 26.52,
        longitude: 93.96,
      });
      mockPrisma.deliverySlab.findMany.mockResolvedValue([]);

      const res = await dispatchRequest(app, {
        method: "POST",
        path: "/api/order/calculate-price",
        headers: { Authorization: `Bearer ${customerToken}` },
        body: {
          restaurantId: validRestaurantId,
          addressId: validAddressId,
          items: [{ menuItemId: validItemId, quantity: 1 }],
        },
      });

      expect(res.statusCode).toBe(400);
      expect(res.body.message).toContain("closed");
    });
  });

  describe("verifyPayment Security", () => {
    it("rejects verifying another user's order (404)", async () => {
      mockPrisma.order.findFirst.mockResolvedValue(null);

      const res = await dispatchRequest(app, {
        method: "POST",
        path: "/api/order/verify-payment",
        headers: { Authorization: `Bearer ${customerToken}` },
        body: {
          razorpay_order_id: "order_rzp_1",
          razorpay_payment_id: "pay_1",
          razorpay_signature: "sig",
          database_order_id: "other-users-order",
        },
      });

      expect(res.statusCode).toBe(404);
      expect(mockPrisma.order.findFirst).toHaveBeenCalledWith({
        where: { id: "other-users-order", userId: "cust-1" },
      });
    });

    it("rejects mismatched razorpayOrderId (400)", async () => {
      mockPrisma.order.findFirst.mockResolvedValue({
        id: "ord-1",
        userId: "cust-1",
        razorpayOrderId: "order_rzp_real",
        paymentStatus: "PENDING",
      });

      const res = await dispatchRequest(app, {
        method: "POST",
        path: "/api/order/verify-payment",
        headers: { Authorization: `Bearer ${customerToken}` },
        body: {
          razorpay_order_id: "order_rzp_forged",
          razorpay_payment_id: "pay_1",
          razorpay_signature: "sig",
          database_order_id: "ord-1",
        },
      });

      expect(res.statusCode).toBe(400);
    });

    it("verifies valid HMAC signature and marks PAID", async () => {
      const rzpOrderId = "order_rzp_valid";
      const rzpPayId = "pay_valid";
      const sig = crypto
        .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET!)
        .update(`${rzpOrderId}|${rzpPayId}`)
        .digest("hex");

      mockPrisma.order.findFirst.mockResolvedValue({
        id: "ord-1",
        userId: "cust-1",
        razorpayOrderId: rzpOrderId,
        paymentStatus: "PENDING",
      });
      mockPrisma.order.update.mockResolvedValue({ id: "ord-1", paymentStatus: "PAID" });

      const res = await dispatchRequest(app, {
        method: "POST",
        path: "/api/order/verify-payment",
        headers: { Authorization: `Bearer ${customerToken}` },
        body: {
          razorpay_order_id: rzpOrderId,
          razorpay_payment_id: rzpPayId,
          razorpay_signature: sig,
          database_order_id: "ord-1",
        },
      });

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
    });
  });

  describe("Order State Machine, History & Details", () => {
    it("rejects invalid transition from CANCELLED to PREPARING", async () => {
      mockPrisma.order.findUnique.mockResolvedValue({
        id: "ord-1",
        status: "CANCELLED",
        paymentMethod: "COD",
        paymentStatus: "COD_PENDING",
        restaurant: { ownerId: "owner-1" },
      });

      const res = await dispatchRequest(app, {
        method: "PATCH",
        path: "/api/order/ord-1/status",
        headers: { Authorization: `Bearer ${ownerToken}` },
        body: { status: "PREPARING" },
      });

      expect(res.statusCode).toBe(400);
      expect(res.body.message).toContain("Invalid status transition");
    });

    it("allows OUT_FOR_DELIVERY -> DELIVERED for owner and SUPER_ADMIN", async () => {
      mockPrisma.order.findUnique.mockResolvedValue({
        id: "ord-1",
        status: "OUT_FOR_DELIVERY",
        paymentMethod: "ONLINE",
        paymentStatus: "PAID",
        razorpayPaymentId: "pay_1",
        restaurant: { ownerId: "owner-1" },
      });
      mockPrisma.order.update.mockResolvedValue({ id: "ord-1", status: "DELIVERED" });

      const res = await dispatchRequest(app, {
        method: "PATCH",
        path: "/api/order/ord-1/status",
        headers: { Authorization: `Bearer ${adminToken}` },
        body: { status: "DELIVERED" },
      });

      expect(res.statusCode).toBe(200);
      expect(res.body.order.status).toBe("DELIVERED");
    });

    it("returns 200 with empty array on /api/order/history when user has no orders", async () => {
      mockPrisma.order.findMany.mockResolvedValue([]);
      const res = await dispatchRequest(app, {
        method: "GET",
        path: "/api/order/history",
        headers: { Authorization: `Bearer ${customerToken}` },
      });
      expect(res.statusCode).toBe(200);
      expect(res.body.orders).toEqual([]);
    });

    it("returns 404 (not 411) when order details not found", async () => {
      mockPrisma.order.findFirst.mockResolvedValue(null);
      const res = await dispatchRequest(app, {
        method: "GET",
        path: "/api/order/nonexistent-id",
        headers: { Authorization: `Bearer ${customerToken}` },
      });
      expect(res.statusCode).toBe(404);
    });
  });

  describe("Soft Delete Menu Item & Super Admin Approval", () => {
    it("soft-deletes menu item instead of hard-deleting", async () => {
      mockPrisma.menuItem.findFirst.mockResolvedValue({
        id: "item-1",
        isDeleted: false,
        restaurant: { ownerId: "owner-1" },
      });
      mockPrisma.menuItem.update.mockResolvedValue({ id: "item-1", isDeleted: true });

      const res = await dispatchRequest(app, {
        method: "DELETE",
        path: "/api/restaurant/delete-item/item-1",
        headers: { Authorization: `Bearer ${ownerToken}` },
      });

      expect(res.statusCode).toBe(200);
      expect(mockPrisma.menuItem.deleteMany).not.toHaveBeenCalled();
      expect(mockPrisma.menuItem.update).toHaveBeenCalledWith({
        where: { id: "item-1" },
        data: { isDeleted: true, isAvailable: false },
      });
    });

    it("allows SUPER_ADMIN to approve a pending restaurant", async () => {
      mockPrisma.restaurant.findUnique.mockResolvedValue({
        id: "rest-1",
        status: "PENDING",
      });
      mockPrisma.restaurant.update.mockResolvedValue({
        id: "rest-1",
        status: "APPROVED",
        isVerified: true,
      });

      const res = await dispatchRequest(app, {
        method: "PATCH",
        path: "/api/restaurant/rest-1/approval",
        headers: { Authorization: `Bearer ${adminToken}` },
        body: { status: "APPROVED" },
      });

      expect(res.statusCode).toBe(200);
      expect(mockPrisma.restaurant.update).toHaveBeenCalledWith({
        where: { id: "rest-1" },
        data: { status: "APPROVED", isVerified: true },
      });
    });
  });

  describe("Customer Restaurant Menu & Address Edit", () => {
    it("GET /api/customer/restaurants/:id/items filters available items and attaches restaurantName", async () => {
      mockPrisma.restaurant.findFirst.mockResolvedValue({
        id: "rest-1",
        name: "Bistro One",
        isOpen: true,
      });
      mockPrisma.menuItem.findMany.mockResolvedValue([
        { id: "m1", name: "Burger", price: 120 },
      ]);

      const res = await dispatchRequest(app, {
        method: "GET",
        path: "/api/customer/restaurants/rest-1/items",
      });

      expect(res.statusCode).toBe(200);
      expect(res.body.items[0].restaurantName).toBe("Bistro One");
      expect(mockPrisma.menuItem.findMany).toHaveBeenCalledWith({
        where: {
          restaurantId: "rest-1",
          isDeleted: false,
          isAvailable: true,
          moderationStatus: "ACTIVE",
        },
        orderBy: { name: "asc" },
      });
    });

    it("PATCH /api/user/address/:id updates owned non-deleted address", async () => {
      mockPrisma.address.findFirst.mockResolvedValue({
        id: "addr-1",
        userId: "cust-1",
        isDeleted: false,
      });
      mockPrisma.address.update.mockResolvedValue({
        id: "addr-1",
        city: "Guwahati",
      });

      const res = await dispatchRequest(app, {
        method: "PATCH",
        path: "/api/user/address/addr-1",
        headers: { Authorization: `Bearer ${customerToken}` },
        body: { city: "Guwahati" },
      });

      expect(res.statusCode).toBe(200);
      expect(res.body.address.city).toBe("Guwahati");
    });
  });

  describe("Restaurant Analytics", () => {
    const analyticsPath = (from: string, to: string) =>
      `/api/order/restaurant/${validRestaurantId}/analytics?from=${from}&to=${to}`;

    it("aggregates summary, zero-fills the daily trend and uses IST day bounds", async () => {
      mockPrisma.restaurant.findUnique.mockResolvedValue({
        id: validRestaurantId,
        ownerId: "owner-1",
      });
      mockPrisma.order.groupBy
        .mockResolvedValueOnce([
          { status: "DELIVERED", _count: { _all: 3 }, _sum: { totalAmount: 900 } },
          { status: "CANCELLED", _count: { _all: 1 }, _sum: { totalAmount: 200 } },
        ])
        .mockResolvedValueOnce([
          { status: "DELIVERED", _count: { _all: 2 }, _sum: { totalAmount: 500 } },
        ]);
      mockPrisma.$queryRaw
        .mockResolvedValueOnce([{ bucket: "2026-12-02", orders: 4, sales: 900 }])
        .mockResolvedValueOnce([
          { id: "m-1", name: "Biryani", qty: 5, revenue: 1250 },
        ]);

      const res = await dispatchRequest(app, {
        method: "GET",
        path: analyticsPath("2026-12-01", "2026-12-03"),
        headers: { Authorization: `Bearer ${ownerToken}` },
      });

      expect(res.statusCode).toBe(200);
      expect(res.body.unit).toBe("day");
      expect(res.body.summary).toEqual({
        totalOrders: 4,
        cancelledOrders: 1,
        netSales: 900,
        avgOrderValue: 300,
      });
      expect(res.body.trend).toEqual([
        { bucket: "2026-12-01", orders: 0, sales: 0 },
        { bucket: "2026-12-02", orders: 4, sales: 900 },
        { bucket: "2026-12-03", orders: 0, sales: 0 },
      ]);
      expect(res.body.topItems[0].name).toBe("Biryani");
      expect(res.body.statusBreakdown).toEqual({ DELIVERED: 3, CANCELLED: 1 });

      const where = (mockPrisma.order.groupBy.mock.calls[0] as any[])[0].where;
      expect(where.restaurantId).toBe(validRestaurantId);
      expect(where.createdAt.gte.toISOString()).toBe("2026-11-30T18:30:00.000Z");
      expect(where.createdAt.lt.toISOString()).toBe("2026-12-03T18:30:00.000Z");

      // Previous period = the 3 days right before (28 Nov – 30 Nov IST)
      expect(res.body.previousSummary).toEqual({
        totalOrders: 2,
        cancelledOrders: 0,
        netSales: 500,
        avgOrderValue: 250,
      });
      const prevWhere = (mockPrisma.order.groupBy.mock.calls[1] as any[])[0].where;
      expect(prevWhere.createdAt.gte.toISOString()).toBe("2026-11-27T18:30:00.000Z");
      expect(prevWhere.createdAt.lt.toISOString()).toBe("2026-11-30T18:30:00.000Z");
    });

    it("returns 24 hourly buckets for a single day and 0 avg with no orders", async () => {
      mockPrisma.restaurant.findUnique.mockResolvedValue({
        id: validRestaurantId,
        ownerId: "owner-1",
      });
      mockPrisma.order.groupBy.mockResolvedValue([]);
      mockPrisma.$queryRaw.mockResolvedValue([]);

      const res = await dispatchRequest(app, {
        method: "GET",
        path: analyticsPath("2026-12-19", "2026-12-19"),
        headers: { Authorization: `Bearer ${ownerToken}` },
      });

      expect(res.statusCode).toBe(200);
      expect(res.body.unit).toBe("hour");
      expect(res.body.trend).toHaveLength(24);
      expect(res.body.trend[0].bucket).toBe("2026-12-19 00");
      expect(res.body.summary.avgOrderValue).toBe(0);
    });

    it("returns monthly buckets for ranges over 31 days", async () => {
      mockPrisma.restaurant.findUnique.mockResolvedValue({
        id: validRestaurantId,
        ownerId: "owner-1",
      });
      mockPrisma.order.groupBy.mockResolvedValue([]);
      mockPrisma.$queryRaw.mockResolvedValue([]);

      const res = await dispatchRequest(app, {
        method: "GET",
        path: analyticsPath("2026-11-15", "2027-01-10"),
        headers: { Authorization: `Bearer ${ownerToken}` },
      });

      expect(res.body.unit).toBe("month");
      expect(res.body.trend.map((t: any) => t.bucket)).toEqual([
        "2026-11",
        "2026-12",
        "2027-01",
      ]);
    });

    it.each([
      ["2026-12-05", "2026-12-01"], // from after to
      ["2026-02-31", "2026-03-01"], // impossible date
      ["2025-01-01", "2026-12-31"], // over 366 days
      ["yesterday", "today"],
    ])("rejects invalid range from=%s to=%s with 400", async (from, to) => {
      const res = await dispatchRequest(app, {
        method: "GET",
        path: analyticsPath(from, to),
        headers: { Authorization: `Bearer ${ownerToken}` },
      });

      expect(res.statusCode).toBe(400);
      expect(mockPrisma.order.groupBy).not.toHaveBeenCalled();
    });

    it("rejects an owner who does not own the restaurant (403)", async () => {
      mockPrisma.restaurant.findUnique.mockResolvedValue({
        id: validRestaurantId,
        ownerId: "someone-else",
      });

      const res = await dispatchRequest(app, {
        method: "GET",
        path: analyticsPath("2026-12-01", "2026-12-03"),
        headers: { Authorization: `Bearer ${ownerToken}` },
      });

      expect(res.statusCode).toBe(403);
      expect(mockPrisma.order.groupBy).not.toHaveBeenCalled();
    });
  });
});
