import { jest, describe, it, expect, beforeEach } from "@jest/globals";
import jwt from "jsonwebtoken";
import { dispatchRequest } from "./testHelper.js";

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-jwt-secret-for-jest";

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
  },
  menuItem: {
    findMany: jest.fn<any>(),
  },
  deliverySlab: {
    findMany: jest.fn<any>(),
  },
  $transaction: jest.fn<any>(),
};

jest.unstable_mockModule("../lib/prisma.js", () => ({
  prisma: mockPrisma,
}));

const { app } = await import("../index.js");

describe("Auth & OTP Fixes", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("POST /api/auth/sendOtp", () => {
    it("sanitizes +91 phone and returns 200", async () => {
      const res = await dispatchRequest(app, {
        method: "POST",
        path: "/api/auth/sendOtp",
        body: { phone: "+919876543210" },
      });

      expect(res.statusCode).toBe(200);
      expect(res.body.phone).toBe("9876543210");
    });

    it("rejects non-string or short phone with 400", async () => {
      const res = await dispatchRequest(app, {
        method: "POST",
        path: "/api/auth/sendOtp",
        body: { phone: 12345 },
      });

      expect(res.statusCode).toBe(400);
    });
  });

  describe("POST /api/auth/verifyOtp", () => {
    it("rejects non-string phone without crashing (400 instead of 500)", async () => {
      const res = await dispatchRequest(app, {
        method: "POST",
        path: "/api/auth/verifyOtp",
        body: { phone: 9876543210, otp: "1234" },
      });

      expect(res.statusCode).toBe(400);
    });

    it("rejects 6-digit OTP when dev OTP is 4 digits", async () => {
      const res = await dispatchRequest(app, {
        method: "POST",
        path: "/api/auth/verifyOtp",
        body: { phone: "+919876543210", otp: "123456" },
      });

      expect(res.statusCode).toBe(400);
    });

    it("rejects wrong 4-digit OTP with 401", async () => {
      const res = await dispatchRequest(app, {
        method: "POST",
        path: "/api/auth/verifyOtp",
        body: { phone: "+919876543210", otp: "9999" },
      });

      expect(res.statusCode).toBe(401);
    });

    it("marks profile incomplete if user only has soft-deleted addresses (queries isDeleted: false)", async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: "user-1",
        phone: "9876543210",
        name: "Ashis",
        role: "CUSTOMER",
        addresses: [],
      });

      const res = await dispatchRequest(app, {
        method: "POST",
        path: "/api/auth/verifyOtp",
        body: { phone: "+919876543210", otp: "1234" },
      });

      expect(res.statusCode).toBe(200);
      expect(mockPrisma.user.findUnique).toHaveBeenCalledWith({
        where: { phone: "9876543210" },
        include: { addresses: { where: { isDeleted: false } } },
      });
      expect(res.body.user.isProfileComplete).toBe(false);
      expect(res.body.token).toBeTruthy();

      const decoded = jwt.verify(res.body.token, process.env.JWT_SECRET!) as {
        userId: string;
        role: string;
      };
      expect(decoded.userId).toBe("user-1");
    });

    it("marks profile complete when user has name and at least one active address", async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: "user-2",
        phone: "9876543210",
        name: "Ashis",
        role: "CUSTOMER",
        addresses: [{ id: "addr-1", isDeleted: false }],
      });

      const res = await dispatchRequest(app, {
        method: "POST",
        path: "/api/auth/verifyOtp",
        body: { phone: "9876543210", otp: "1234" },
      });

      expect(res.statusCode).toBe(200);
      expect(res.body.user.isProfileComplete).toBe(true);
    });
  });

  describe("Removed Firebase & Duplicate Routes", () => {
    it("does not expose /api/auth/updateUser duplicate route", async () => {
      const res = await dispatchRequest(app, {
        method: "POST",
        path: "/api/auth/updateUser",
        body: { name: "Test" },
      });

      expect(res.statusCode).toBe(404);
    });

    it("throws explicitly if JWT_SECRET is missing", async () => {
      const { getJwtSecret } = await import("../lib/authConfig.js");
      const prev = process.env.JWT_SECRET;
      process.env.JWT_SECRET = "";
      expect(() => getJwtSecret()).toThrow("JWT_SECRET environment variable is required");
      process.env.JWT_SECRET = prev;
    });
  });
});
