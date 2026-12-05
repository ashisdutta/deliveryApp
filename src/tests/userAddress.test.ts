import { jest, describe, it, expect, beforeEach } from "@jest/globals";
import jwt from "jsonwebtoken";
import { dispatchRequest } from "./testHelper.js";

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-jwt-secret-for-jest";

const mockTx = {
  address: {
    count: jest.fn<any>(),
    updateMany: jest.fn<any>(),
    create: jest.fn<any>(),
    update: jest.fn<any>(),
    findFirst: jest.fn<any>(),
  },
};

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
    create: jest.fn<any>(),
  },
  menuItem: {
    findMany: jest.fn<any>(),
  },
  deliverySlab: {
    findMany: jest.fn<any>(),
  },
  $transaction: jest.fn<any>(async (arg: any) => {
    if (typeof arg === "function") {
      return arg(mockTx);
    }
    return Promise.all(arg);
  }),
};

jest.unstable_mockModule("../lib/prisma.js", () => ({
  prisma: mockPrisma,
}));

const { app } = await import("../index.js");

const customerToken = jwt.sign(
  { userId: "user-123", role: "CUSTOMER" },
  process.env.JWT_SECRET
);
const ownerToken = jwt.sign(
  { userId: "owner-123", role: "RESTAURANT_OWNER" },
  process.env.JWT_SECRET
);

describe("User & Address Integrity Fixes", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("POST /api/user/address", () => {
    it("unsets previous defaults and marks newly added address as default", async () => {
      mockTx.address.count.mockResolvedValue(1);
      mockTx.address.updateMany.mockResolvedValue({ count: 1 });
      mockTx.address.create.mockResolvedValue({
        id: "addr-2",
        street: "MG Road",
        city: "Golaghat",
        state: "Assam",
        zipCode: "785621",
        isDefault: true,
        userId: "user-123",
      });

      const res = await dispatchRequest(app, {
        method: "POST",
        path: "/api/user/address",
        headers: { Authorization: `Bearer ${customerToken}` },
        body: {
          street: "MG Road",
          city: "Golaghat",
          state: "Assam",
          zipCode: "785621",
          latitude: 26.52,
          longitude: 93.96,
        },
      });

      expect(res.statusCode).toBe(201);
      expect(mockTx.address.updateMany).toHaveBeenCalledWith({
        where: { userId: "user-123", isDeleted: false },
        data: { isDefault: false },
      });
      expect(mockTx.address.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ isDefault: true, userId: "user-123" }),
        })
      );
    });
  });

  describe("DELETE /api/user/address/:id", () => {
    it("returns 404 when address is missing or already soft-deleted", async () => {
      mockPrisma.address.findFirst.mockResolvedValue(null);

      const res = await dispatchRequest(app, {
        method: "DELETE",
        path: "/api/user/address/addr-deleted",
        headers: { Authorization: `Bearer ${customerToken}` },
      });

      expect(res.statusCode).toBe(404);
      expect(mockPrisma.address.findFirst).toHaveBeenCalledWith({
        where: { id: "addr-deleted", userId: "user-123", isDeleted: false },
      });
    });

    it("clears isDefault and promotes newest active address on soft delete", async () => {
      mockPrisma.address.findFirst.mockResolvedValue({
        id: "addr-1",
        userId: "user-123",
        isDefault: true,
        isDeleted: false,
      });
      mockTx.address.findFirst.mockResolvedValue({
        id: "addr-2",
        userId: "user-123",
        isDeleted: false,
      });

      const res = await dispatchRequest(app, {
        method: "DELETE",
        path: "/api/user/address/addr-1",
        headers: { Authorization: `Bearer ${customerToken}` },
      });

      expect(res.statusCode).toBe(200);
      expect(mockTx.address.update).toHaveBeenNthCalledWith(1, {
        where: { id: "addr-1" },
        data: { isDeleted: true, isDefault: false },
      });
      expect(mockTx.address.update).toHaveBeenNthCalledWith(2, {
        where: { id: "addr-2" },
        data: { isDefault: true },
      });
    });
  });

  describe("GET /api/user/addresses/default", () => {
    it("filters out soft-deleted addresses on both default and fallback queries", async () => {
      mockPrisma.address.findFirst.mockResolvedValue(null);

      const res = await dispatchRequest(app, {
        method: "GET",
        path: "/api/user/addresses/default",
        headers: { Authorization: `Bearer ${customerToken}` },
      });

      expect(res.statusCode).toBe(200);
      expect(res.body).toBeNull();
      expect(mockPrisma.address.findFirst).toHaveBeenNthCalledWith(1, {
        where: { userId: "user-123", isDefault: true, isDeleted: false },
      });
      expect(mockPrisma.address.findFirst).toHaveBeenNthCalledWith(2, {
        where: { userId: "user-123", isDeleted: false },
        orderBy: { createdAt: "desc" },
      });
    });
  });

  describe("PATCH /api/user/addresses/:id/default", () => {
    it("returns 404 when trying to activate a deleted or unowned address", async () => {
      mockPrisma.address.findFirst.mockResolvedValue(null);

      const res = await dispatchRequest(app, {
        method: "PATCH",
        path: "/api/user/addresses/addr-999/default",
        headers: { Authorization: `Bearer ${customerToken}` },
      });

      expect(res.statusCode).toBe(404);
    });

    it("clears previous defaults and activates the selected non-deleted address", async () => {
      mockPrisma.address.findFirst.mockResolvedValue({
        id: "addr-2",
        userId: "user-123",
        isDeleted: false,
      });
      mockPrisma.address.updateMany.mockResolvedValue({ count: 1 });
      mockPrisma.address.update.mockResolvedValue({ id: "addr-2", isDefault: true });

      const res = await dispatchRequest(app, {
        method: "PATCH",
        path: "/api/user/addresses/addr-2/default",
        headers: { Authorization: `Bearer ${customerToken}` },
      });

      expect(res.statusCode).toBe(200);
      expect(mockPrisma.address.updateMany).toHaveBeenCalledWith({
        where: { userId: "user-123", isDeleted: false },
        data: { isDefault: false },
      });
      expect(mockPrisma.address.update).toHaveBeenCalledWith({
        where: { id: "addr-2" },
        data: { isDefault: true },
      });
    });
  });

  describe("PUT /api/user/update", () => {
    it("blocks changing phone number without OTP verification", async () => {
      mockPrisma.user.findUnique.mockResolvedValue({ phone: "9876543210" });

      const res = await dispatchRequest(app, {
        method: "PUT",
        path: "/api/user/update",
        headers: { Authorization: `Bearer ${customerToken}` },
        body: { name: "New Name", phone: "1112223334" },
      });

      expect(res.statusCode).toBe(400);
      expect(res.body.message).toContain("OTP");
      expect(mockPrisma.user.update).not.toHaveBeenCalled();
    });

    it("rejects invalid short name with 400", async () => {
      const res = await dispatchRequest(app, {
        method: "PUT",
        path: "/api/user/update",
        headers: { Authorization: `Bearer ${customerToken}` },
        body: { name: "A" },
      });

      expect(res.statusCode).toBe(400);
    });

    it("updates name cleanly when valid", async () => {
      mockPrisma.user.update.mockResolvedValue({
        id: "user-123",
        name: "Ashis Dutta",
        phone: "9876543210",
        role: "CUSTOMER",
      });

      const res = await dispatchRequest(app, {
        method: "PUT",
        path: "/api/user/update",
        headers: { Authorization: `Bearer ${customerToken}` },
        body: { name: "Ashis Dutta" },
      });

      expect(res.statusCode).toBe(200);
      expect(res.body.user.name).toBe("Ashis Dutta");
    });
  });

  describe("GET /api/user/me", () => {
    it("returns isProfileComplete true when user has name and active address", async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: "user-123",
        name: "Ashis",
        phone: "9876543210",
        role: "CUSTOMER",
        addresses: [{ id: "addr-1" }],
      });

      const res = await dispatchRequest(app, {
        method: "GET",
        path: "/api/user/me",
        headers: { Authorization: `Bearer ${customerToken}` },
      });

      expect(res.statusCode).toBe(200);
      expect(res.body.isProfileComplete).toBe(true);
    });

    it("returns isProfileComplete false when user has no name or no active addresses", async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: "user-123",
        name: null,
        phone: "9876543210",
        role: "CUSTOMER",
        addresses: [{ id: "addr-1" }],
      });

      const res = await dispatchRequest(app, {
        method: "GET",
        path: "/api/user/me",
        headers: { Authorization: `Bearer ${customerToken}` },
      });

      expect(res.statusCode).toBe(200);
      expect(res.body.isProfileComplete).toBe(false);
    });
  });

  describe("POST /api/order/calculate-price address ownership & soft-delete check", () => {
    it("queries address scoped by userId and isDeleted: false", async () => {
      const restaurantId = "11111111-1111-4111-8111-111111111111";
      const addressId = "22222222-2222-4222-8222-222222222222";
      const menuItemId = "33333333-3333-4333-8333-333333333333";

      mockPrisma.menuItem.findMany.mockResolvedValue([
        { id: menuItemId, price: 100 },
      ]);
      mockPrisma.restaurant.findUnique.mockResolvedValue({
        id: restaurantId,
        isOpen: true,
        isVerified: true,
        status: "APPROVED",
        address: { latitude: 26.52, longitude: 93.96 },
      });
      mockPrisma.address.findFirst.mockResolvedValue(null);
      mockPrisma.deliverySlab.findMany.mockResolvedValue([]);

      const res = await dispatchRequest(app, {
        method: "POST",
        path: "/api/order/calculate-price",
        headers: { Authorization: `Bearer ${customerToken}` },
        body: {
          restaurantId,
          addressId,
          items: [{ menuItemId, quantity: 1 }],
        },
      });

      expect(res.statusCode).toBe(400);
      expect(res.body.message).toBe("Delivery address not found.");
      expect(mockPrisma.address.findFirst).toHaveBeenCalledWith({
        where: {
          id: addressId,
          isDeleted: false,
          userId: "user-123",
        },
      });
    });
  });

  describe("POST /api/restaurant/add-restaurant coordinate guard", () => {
    it("rejects (0, 0) coordinates", async () => {
      const res = await dispatchRequest(app, {
        method: "POST",
        path: "/api/restaurant/add-restaurant",
        headers: { Authorization: `Bearer ${ownerToken}` },
        body: {
          name: "Test Bistro",
          street: "123 Main",
          city: "Golaghat",
          state: "Assam",
          zipCode: "785621",
          latitude: 0,
          longitude: 0,
        },
      });

      expect(res.statusCode).toBe(400);
    });
  });
});
