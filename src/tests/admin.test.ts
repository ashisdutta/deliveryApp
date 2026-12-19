import { jest, describe, it, expect, beforeEach, afterEach } from "@jest/globals";
import jwt from "jsonwebtoken";
import { dispatchRequest } from "./testHelper.js";

process.env.JWT_SECRET =
  process.env.JWT_SECRET || "test-jwt-secret-key-for-jest";

const mockPrisma: any = {
  user: {
    findUnique: jest.fn(),
    findMany: jest.fn(),
    findFirst: jest.fn(),
    count: jest.fn(),
    update: jest.fn(),
  },
  restaurant: {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn(),
    count: jest.fn(),
    update: jest.fn(),
  },
  address: {
    findFirst: jest.fn(),
  },
  menuItem: {
    findFirst: jest.fn(),
    findMany: jest.fn(),
    count: jest.fn(),
    update: jest.fn(),
  },
  deliverySlab: {
    findMany: jest.fn(),
    findFirst: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  },
  restaurantStatusHistory: {
    create: jest.fn(),
  },
  restaurantDocument: {
    findMany: jest.fn(),
    findFirst: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  },
  adminAuditLog: {
    create: jest.fn(),
    findMany: jest.fn(),
    count: jest.fn(),
  },
  $queryRaw: jest.fn(),
  $transaction: jest.fn(async (arg: any) => {
    if (typeof arg === "function") {
      return arg(mockPrisma);
    }
    return Promise.all(arg);
  }),
};

jest.unstable_mockModule("../lib/prisma.js", () => ({
  prisma: mockPrisma,
}));

const { app } = await import("../index.js");

const signToken = (
  userId: string,
  role: "CUSTOMER" | "RESTAURANT_OWNER" | "SUPER_ADMIN",
  tokenVersion = 0,
  expiresIn: jwt.SignOptions["expiresIn"] = "1h"
) =>
  jwt.sign({ userId, role, tokenVersion }, process.env.JWT_SECRET!, {
    expiresIn,
  });

const adminToken = signToken("admin-1", "SUPER_ADMIN", 0);
const ownerToken = signToken("owner-1", "RESTAURANT_OWNER", 0);
const customerToken = signToken("cust-1", "CUSTOMER", 0);

describe("Super Admin Backend", () => {
  const originalNodeEnv = process.env.NODE_ENV;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.NODE_ENV = originalNodeEnv;
    // Default DB user lookup for SUPER_ADMIN
    mockPrisma.user.findUnique.mockResolvedValue({
      id: "admin-1",
      role: "SUPER_ADMIN",
      tokenVersion: 0,
    });
  });

  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv;
  });

  describe("1. Authentication, Authorization & Session Security", () => {
    it("returns 401 when no token is provided", async () => {
      const res = await dispatchRequest(app, {
        method: "GET",
        path: "/api/admin/dashboard",
      });
      expect(res.statusCode).toBe(401);
    });

    it("returns 403 for CUSTOMER role", async () => {
      mockPrisma.user.findUnique.mockResolvedValueOnce({
        id: "cust-1",
        role: "CUSTOMER",
        tokenVersion: 0,
      });
      const res = await dispatchRequest(app, {
        method: "GET",
        path: "/api/admin/dashboard",
        headers: { Authorization: `Bearer ${customerToken}` },
      });
      expect(res.statusCode).toBe(403);
    });

    it("returns 403 for RESTAURANT_OWNER role", async () => {
      mockPrisma.user.findUnique.mockResolvedValueOnce({
        id: "owner-1",
        role: "RESTAURANT_OWNER",
        tokenVersion: 0,
      });
      const res = await dispatchRequest(app, {
        method: "GET",
        path: "/api/admin/dashboard",
        headers: { Authorization: `Bearer ${ownerToken}` },
      });
      expect(res.statusCode).toBe(403);
    });

    it("rejects expired JWT with 401", async () => {
      const expiredToken = signToken("admin-1", "SUPER_ADMIN", 0, "-1s");
      const res = await dispatchRequest(app, {
        method: "GET",
        path: "/api/admin/dashboard",
        headers: { Authorization: `Bearer ${expiredToken}` },
      });
      expect(res.statusCode).toBe(401);
    });

    it("rejects revoked session (tokenVersion mismatch) with 401", async () => {
      mockPrisma.user.findUnique.mockResolvedValueOnce({
        id: "admin-1",
        role: "SUPER_ADMIN",
        tokenVersion: 2,
      });
      const res = await dispatchRequest(app, {
        method: "GET",
        path: "/api/admin/dashboard",
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(res.statusCode).toBe(401);
    });

    it("prevents stale JWT permissions when admin is demoted in DB (403)", async () => {
      mockPrisma.user.findUnique.mockResolvedValueOnce({
        id: "admin-1",
        role: "CUSTOMER",
        tokenVersion: 0,
      });
      const res = await dispatchRequest(app, {
        method: "GET",
        path: "/api/admin/dashboard",
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(res.statusCode).toBe(403);
    });

    it("rejects mock OTP in production mode with 503", async () => {
      process.env.NODE_ENV = "production";
      const res = await dispatchRequest(app, {
        method: "POST",
        path: "/api/auth/verifyOtp",
        body: { phone: "9876543210", otp: "1234" },
      });
      expect(res.statusCode).toBe(503);
    });
  });

  describe("2. Dashboard Aggregation", () => {
    it("returns aggregated stats without order/payment metrics", async () => {
      mockPrisma.restaurant.count.mockResolvedValue(5);
      mockPrisma.user.count.mockResolvedValue(10);
      mockPrisma.menuItem.count.mockResolvedValue(25);
      mockPrisma.restaurant.findMany.mockResolvedValue([]);
      mockPrisma.adminAuditLog.findMany.mockResolvedValue([]);
      mockPrisma.$queryRaw
        .mockResolvedValueOnce([{ date: "2026-12-19", count: 2 }])
        .mockResolvedValueOnce([{ city: "Guwahati", count: 5 }]);

      const res = await dispatchRequest(app, {
        method: "GET",
        path: "/api/admin/dashboard?startDate=2026-12-01&endDate=2026-12-19",
        headers: { Authorization: `Bearer ${adminToken}` },
      });

      expect(res.statusCode).toBe(200);
      expect(res.body.data.restaurants.total).toBe(5);
      expect(res.body.data.users.totalCustomers).toBe(10);
      expect(res.body.data.menuItems.total).toBe(25);
      expect(res.body.data.registrationsByDate).toEqual([
        { date: "2026-12-19", count: 2 },
      ]);
      expect(res.body.data.distributionByCity).toEqual([
        { city: "Guwahati", count: 5 },
      ]);
      expect(res.body.data.orders).toBeUndefined();
      expect(res.body.data.revenue).toBeUndefined();
    });

    it("rejects invalid date range", async () => {
      const res = await dispatchRequest(app, {
        method: "GET",
        path: "/api/admin/dashboard?startDate=2026-12-20&endDate=2026-12-01",
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(res.statusCode).toBe(400);
    });
  });

  describe("3. Restaurant Listing, Filtering & Pagination", () => {
    it("supports filtering, sorting, and clamps pagination bounds", async () => {
      mockPrisma.restaurant.findMany.mockResolvedValue([
        {
          id: "rest-1",
          name: "Spice Hub",
          imageUrl: null,
          ownerId: "owner-1",
          status: "APPROVED",
          isVerified: true,
          isOpen: true,
          createdAt: new Date("2026-12-01T00:00:00Z"),
          address: {
            id: "addr-1",
            street: "GS Road",
            city: "Guwahati",
            state: "Assam",
            zipCode: "781005",
            country: "India",
          },
          _count: { menuItems: 12 },
        },
      ]);
      mockPrisma.restaurant.count.mockResolvedValue(1);
      mockPrisma.user.findMany.mockResolvedValue([
        { id: "owner-1", name: "Rohan", phone: "9876543210" },
      ]);

      const res = await dispatchRequest(app, {
        method: "GET",
        path: "/api/admin/restaurants?page=-5&limit=500&city=Guwahati&status=APPROVED&isOpen=true&sortBy=name&sortOrder=asc",
        headers: { Authorization: `Bearer ${adminToken}` },
      });

      expect(res.statusCode).toBe(200);
      expect(res.body.pagination).toEqual({
        page: 1,
        limit: 100,
        total: 1,
        totalPages: 1,
      });
      expect(res.body.data[0].menuItemCount).toBe(12);
      expect(res.body.data[0].owner.name).toBe("Rohan");
    });
  });

  describe("4. Restaurant Approval, Suspension & Resubmission", () => {
    it("approves PENDING restaurant and records status history + audit log", async () => {
      mockPrisma.restaurant.findUnique.mockResolvedValue({
        id: "rest-1",
        status: "PENDING",
        isVerified: false,
        isOpen: true,
      });
      mockPrisma.restaurant.update.mockResolvedValue({
        id: "rest-1",
        status: "APPROVED",
        isVerified: true,
        isOpen: true,
      });

      const res = await dispatchRequest(app, {
        method: "PATCH",
        path: "/api/admin/restaurants/rest-1/approval",
        headers: { Authorization: `Bearer ${adminToken}` },
        body: { status: "APPROVED" },
      });

      expect(res.statusCode).toBe(200);
      expect(res.body.data.isVerified).toBe(true);
      expect(mockPrisma.restaurantStatusHistory.create).toHaveBeenCalled();
      expect(mockPrisma.adminAuditLog.create).toHaveBeenCalled();
    });

    it("requires reason when rejecting or suspending", async () => {
      const res = await dispatchRequest(app, {
        method: "PATCH",
        path: "/api/admin/restaurants/rest-1/approval",
        headers: { Authorization: `Bearer ${adminToken}` },
        body: { status: "SUSPENDED" },
      });
      expect(res.statusCode).toBe(400);
    });

    it("rejects invalid state transition REJECTED -> APPROVED", async () => {
      mockPrisma.restaurant.findUnique.mockResolvedValue({
        id: "rest-1",
        status: "REJECTED",
        isVerified: false,
      });

      const res = await dispatchRequest(app, {
        method: "PATCH",
        path: "/api/admin/restaurants/rest-1/approval",
        headers: { Authorization: `Bearer ${adminToken}` },
        body: { status: "APPROVED" },
      });
      expect(res.statusCode).toBe(400);
    });

    it("handles idempotent repeat approval safely", async () => {
      mockPrisma.restaurant.findUnique.mockResolvedValue({
        id: "rest-1",
        status: "APPROVED",
        isVerified: true,
      });

      const res = await dispatchRequest(app, {
        method: "PATCH",
        path: "/api/admin/restaurants/rest-1/approval",
        headers: { Authorization: `Bearer ${adminToken}` },
        body: { status: "APPROVED" },
      });

      expect(res.statusCode).toBe(200);
      expect(res.body.idempotent).toBe(true);
      expect(mockPrisma.restaurant.update).not.toHaveBeenCalled();
    });

    it("prevents owner from bypassing suspension via toggle-status", async () => {
      mockPrisma.restaurant.findUnique.mockResolvedValue({
        id: "rest-1",
        ownerId: "owner-1",
        status: "SUSPENDED",
        isOpen: false,
      });

      const res = await dispatchRequest(app, {
        method: "PATCH",
        path: "/api/restaurant/rest-1/toggle-status",
        headers: { Authorization: `Bearer ${ownerToken}` },
      });
      expect(res.statusCode).toBe(403);
    });

    it("allows owner to resubmit a REJECTED restaurant back to PENDING", async () => {
      mockPrisma.restaurant.findUnique.mockResolvedValue({
        id: "rest-1",
        ownerId: "owner-1",
        status: "REJECTED",
        address: { id: "addr-1" },
      });
      mockPrisma.restaurant.update.mockResolvedValue({
        id: "rest-1",
        status: "PENDING",
        isVerified: false,
      });

      const res = await dispatchRequest(app, {
        method: "PATCH",
        path: "/api/restaurant/rest-1/resubmit",
        headers: { Authorization: `Bearer ${ownerToken}` },
        body: { name: "Updated Kitchen" },
      });

      expect(res.statusCode).toBe(200);
      expect(res.body.restaurant.status).toBe("PENDING");
      expect(mockPrisma.restaurantStatusHistory.create).toHaveBeenCalled();
    });
  });

  describe("5. Menu Inspection & Moderation", () => {
    it("inspects complete menu including unavailable and disabled items", async () => {
      mockPrisma.restaurant.findUnique.mockResolvedValue({
        id: "rest-1",
        name: "Spice Hub",
      });
      mockPrisma.menuItem.findMany.mockResolvedValue([
        {
          id: "item-1",
          name: "Paneer Tikka",
          isAvailable: false,
          moderationStatus: "DISABLED",
        },
      ]);
      mockPrisma.menuItem.count.mockResolvedValue(1);

      const res = await dispatchRequest(app, {
        method: "GET",
        path: "/api/admin/restaurants/rest-1/menu-items?moderationStatus=DISABLED",
        headers: { Authorization: `Bearer ${adminToken}` },
      });

      expect(res.statusCode).toBe(200);
      expect(res.body.data).toHaveLength(1);
    });

    it("requires reason to disable menu item and records audit log", async () => {
      const badRes = await dispatchRequest(app, {
        method: "PATCH",
        path: "/api/admin/menu-items/item-1/moderation",
        headers: { Authorization: `Bearer ${adminToken}` },
        body: { action: "DISABLE" },
      });
      expect(badRes.statusCode).toBe(400);

      mockPrisma.menuItem.findFirst.mockResolvedValue({
        id: "item-1",
        isDeleted: false,
        moderationStatus: "ACTIVE",
        isAvailable: false,
      });
      mockPrisma.menuItem.update.mockResolvedValue({
        id: "item-1",
        moderationStatus: "DISABLED",
        isAvailable: false,
      });

      const okRes = await dispatchRequest(app, {
        method: "PATCH",
        path: "/api/admin/menu-items/item-1/moderation",
        headers: { Authorization: `Bearer ${adminToken}` },
        body: { action: "DISABLE", reason: "Prohibited item" },
      });

      expect(okRes.statusCode).toBe(200);
      expect(mockPrisma.adminAuditLog.create).toHaveBeenCalled();
    });

    it("prevents owner from bypassing moderation via isAvailable", async () => {
      mockPrisma.menuItem.findFirst.mockResolvedValue({
        id: "item-1",
        isDeleted: false,
        moderationStatus: "DISABLED",
        restaurant: { ownerId: "owner-1" },
      });

      const res = await dispatchRequest(app, {
        method: "PATCH",
        path: "/api/restaurant/item/item-1",
        headers: { Authorization: `Bearer ${ownerToken}` },
        body: { isAvailable: true },
      });
      expect(res.statusCode).toBe(403);
    });

    it("blocks moderated items in priceCalculator eligibility check", async () => {
      mockPrisma.menuItem.findMany.mockResolvedValue([]); // Excluded by moderationStatus: ACTIVE
      mockPrisma.restaurant.findUnique.mockResolvedValue({
        id: "rest-1",
        isVerified: true,
        status: "APPROVED",
        isOpen: true,
        address: { latitude: 26.14, longitude: 91.73 },
      });
      mockPrisma.address.findFirst.mockResolvedValue({
        id: "addr-1",
        latitude: 26.15,
        longitude: 91.74,
      });
      mockPrisma.deliverySlab.findMany.mockResolvedValue([
        { minDistance: 0, maxDistance: 10, price: 30 },
      ]);

      const res = await dispatchRequest(app, {
        method: "POST",
        path: "/api/order/calculate-price",
        headers: { Authorization: `Bearer ${customerToken}` },
        body: {
          restaurantId: "11111111-1111-4111-8111-111111111111",
          addressId: "22222222-2222-4222-8222-222222222222",
          items: [
            { menuItemId: "33333333-3333-4333-8333-333333333333", quantity: 1 },
          ],
        },
      });

      expect(res.statusCode).toBe(400);
      expect(res.body.message).toMatch(/unavailable/i);
    });
  });

  describe("6. Audit Logs Immutability, Owner Directory, Slabs & Backward Compatibility", () => {
    it("lists audit logs and rejects mutation methods on /api/admin/audit-logs", async () => {
      mockPrisma.adminAuditLog.findMany.mockResolvedValue([
        { id: "log-1", action: "RESTAURANT_APPROVED" },
      ]);
      mockPrisma.adminAuditLog.count.mockResolvedValue(1);

      const getRes = await dispatchRequest(app, {
        method: "GET",
        path: "/api/admin/audit-logs?action=RESTAURANT_APPROVED",
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(getRes.statusCode).toBe(200);
      expect(getRes.body.data).toHaveLength(1);

      const delRes = await dispatchRequest(app, {
        method: "DELETE",
        path: "/api/admin/audit-logs/log-1",
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(delRes.statusCode).toBe(404);
    });

    it("enforces role and ownership on GET /api/restaurant/:id/items", async () => {
      const custRes = await dispatchRequest(app, {
        method: "GET",
        path: "/api/restaurant/rest-1/items",
        headers: { Authorization: `Bearer ${customerToken}` },
      });
      expect(custRes.statusCode).toBe(403);

      mockPrisma.restaurant.findUnique.mockResolvedValue({
        id: "rest-1",
        ownerId: "other-owner",
      });
      const otherOwnerRes = await dispatchRequest(app, {
        method: "GET",
        path: "/api/restaurant/rest-1/items",
        headers: { Authorization: `Bearer ${ownerToken}` },
      });
      expect(otherOwnerRes.statusCode).toBe(403);
    });

    it("creates delivery slab via /api/admin/delivery-slabs and records audit log", async () => {
      mockPrisma.deliverySlab.findFirst.mockResolvedValue(null);
      mockPrisma.deliverySlab.create.mockResolvedValue({
        id: "slab-1",
        minDistance: 0,
        maxDistance: 5,
        price: 25,
      });

      const res = await dispatchRequest(app, {
        method: "POST",
        path: "/api/admin/delivery-slabs",
        headers: { Authorization: `Bearer ${adminToken}` },
        body: { minDistance: 0, maxDistance: 5, price: 25 },
      });

      expect(res.statusCode).toBe(201);
      expect(mockPrisma.adminAuditLog.create).toHaveBeenCalled();
    });
  });
});
