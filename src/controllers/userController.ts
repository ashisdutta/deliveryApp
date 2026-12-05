import { type Request, type Response } from "express";
import { prisma } from "../lib/prisma.js";
import {
  addressSchema,
  updateAddressSchema,
  updateUserSchema,
} from "../types/types.js";
import "dotenv/config";

// --- Add a New Address ---
export const addAddress = async (req: Request, res: Response) => {
  const { userId } = req.user!;

  const validation = addressSchema.safeParse(req.body);
  if (!validation.success) {
    return res.status(400).json({
      message: "Invalid address data",
      errors: validation.error.format(),
    });
  }

  const { isDefault: requestedDefault, ...addressFields } = validation.data;

  try {
    const newAddress = await prisma.$transaction(async (tx) => {
      const activeCount = await tx.address.count({
        where: { userId, isDeleted: false },
      });

      // First active address or omitted/true flag becomes the active default
      const shouldBeDefault =
        activeCount === 0 || requestedDefault !== false;

      if (shouldBeDefault) {
        await tx.address.updateMany({
          where: { userId, isDeleted: false },
          data: { isDefault: false },
        });
      }

      return tx.address.create({
        data: {
          ...addressFields,
          latitude: addressFields.latitude ?? null,
          longitude: addressFields.longitude ?? null,
          label: addressFields.label ?? null,
          isDefault: shouldBeDefault,
          userId,
        },
      });
    });

    return res.status(201).json({
      message: "Address added successfully",
      address: newAddress,
    });
  } catch (error) {
    console.error("Add Address Error:", error);
    return res.status(500).json({ message: "Failed to add address" });
  }
};

// --- Delete an Address ---
export const deleteAddress = async (req: Request, res: Response) => {
  const { userId } = req.user!;
  const addressId = req.params.id as string;

  try {
    const existingAddress = await prisma.address.findFirst({
      where: { id: addressId, userId, isDeleted: false },
    });

    if (!existingAddress) {
      return res
        .status(404)
        .json({ message: "Address not found or unauthorized" });
    }

    await prisma.$transaction(async (tx) => {
      // Soft delete and explicitly clear isDefault
      await tx.address.update({
        where: { id: addressId },
        data: { isDeleted: true, isDefault: false },
      });

      // If the deleted address was default, promote the newest active address
      if (existingAddress.isDefault) {
        const nextAddress = await tx.address.findFirst({
          where: { userId, isDeleted: false, id: { not: addressId } },
          orderBy: { createdAt: "desc" },
        });

        if (nextAddress) {
          await tx.address.update({
            where: { id: nextAddress.id },
            data: { isDefault: true },
          });
        }
      }
    });

    return res.status(200).json({ message: "Address removed successfully" });
  } catch (error) {
    console.error("Delete Address Error:", error);
    return res.status(500).json({ message: "Failed to delete address" });
  }
};

// --- Update an Existing Address ---
export const updateAddress = async (req: Request, res: Response) => {
  const { userId } = req.user!;
  const addressId = req.params.id as string;

  const validation = updateAddressSchema.safeParse(req.body);
  if (!validation.success) {
    return res.status(400).json({
      message: "Invalid address data",
      errors: validation.error.format(),
    });
  }

  try {
    const existing = await prisma.address.findFirst({
      where: { id: addressId, userId, isDeleted: false },
    });

    if (!existing) {
      return res.status(404).json({ message: "Address not found" });
    }

    const { isDefault, ...fields } = validation.data;

    const updated = await prisma.$transaction(async (tx) => {
      if (isDefault === true) {
        await tx.address.updateMany({
          where: { userId, isDeleted: false },
          data: { isDefault: false },
        });
      }

      return tx.address.update({
        where: { id: addressId },
        data: {
          ...(fields.street !== undefined && { street: fields.street }),
          ...(fields.city !== undefined && { city: fields.city }),
          ...(fields.state !== undefined && { state: fields.state }),
          ...(fields.zipCode !== undefined && { zipCode: fields.zipCode }),
          ...(fields.country !== undefined && { country: fields.country }),
          ...(fields.latitude !== undefined && { latitude: fields.latitude }),
          ...(fields.longitude !== undefined && { longitude: fields.longitude }),
          ...(fields.label !== undefined && { label: fields.label }),
          ...(isDefault !== undefined && { isDefault }),
        },
      });
    });

    return res.status(200).json({
      message: "Address updated successfully",
      address: updated,
    });
  } catch (error) {
    console.error("Update Address Error:", error);
    return res.status(500).json({ message: "Failed to update address" });
  }
};

// --- Update User ---
export const updateUser = async (req: Request, res: Response) => {
  const { userId } = req.user!;

  if (req.body?.phone !== undefined) {
    const existingUser = await prisma.user.findUnique({
      where: { id: userId },
      select: { phone: true },
    });
    const sanitizedIncoming =
      typeof req.body.phone === "string"
        ? req.body.phone.replace(/\D/g, "").slice(-10)
        : "";
    if (!existingUser || sanitizedIncoming !== existingUser.phone) {
      return res.status(400).json({
        message: "Phone number cannot be changed without OTP verification",
      });
    }
  }

  const validation = updateUserSchema.safeParse(req.body);
  if (!validation.success) {
    return res.status(400).json({
      message: validation.error.issues[0]?.message || "Invalid user update data",
    });
  }

  const { name } = validation.data;
  if (!name) {
    return res.status(400).json({ message: "Name is required" });
  }

  try {
    const updated = await prisma.user.update({
      where: { id: userId },
      data: { name },
      select: { id: true, name: true, phone: true, role: true },
    });

    return res.status(200).json({
      msg: "Update successful",
      user: updated,
    });
  } catch (error) {
    console.error("Update Error:", error);
    return res.status(500).json({
      message: "Failed to update user",
    });
  }
};

// @desc    Get current user profile
// @route   GET /api/user/me
export const getUserProfile = async (req: Request, res: Response) => {
  if (!req.user) {
    res.status(401).json({ message: "Not authenticated" });
    return;
  }

  const user = await prisma.user.findUnique({
    where: { id: req.user.userId },
    select: {
      id: true,
      name: true,
      phone: true,
      role: true,
      addresses: {
        where: { isDeleted: false },
        select: { id: true },
      },
    },
  });

  if (!user) {
    res.status(404).json({ message: "User not found" });
    return;
  }

  const isProfileComplete = !!(
    user.name &&
    user.name.trim().length > 0 &&
    user.addresses.length > 0
  );

  res.json({
    id: user.id,
    name: user.name,
    phone: user.phone,
    role: user.role,
    isProfileComplete,
  });
};

// @desc    Get logged in user's addresses
// @route   GET /api/user/addresses
export const getMyAddresses = async (req: Request, res: Response) => {
  const { userId } = req.user!;

  try {
    const addresses = await prisma.address.findMany({
      where: { userId, isDeleted: false },
      orderBy: { createdAt: "desc" },
    });

    return res.status(200).json(addresses);
  } catch (error) {
    console.error("Get Addresses Error:", error);
    return res.status(500).json({ message: "Failed to fetch addresses" });
  }
};

// @desc    Set a specific address as the active/default
// @route   PATCH /api/user/addresses/:id/default
export const setActiveAddress = async (req: Request, res: Response) => {
  const { userId } = req.user!;
  const addressId = req.params.id as string;

  try {
    const existing = await prisma.address.findFirst({
      where: { id: addressId, userId, isDeleted: false },
    });

    if (!existing) {
      return res.status(404).json({ message: "Address not found" });
    }

    await prisma.$transaction([
      prisma.address.updateMany({
        where: { userId, isDeleted: false },
        data: { isDefault: false },
      }),
      prisma.address.update({
        where: { id: addressId },
        data: { isDefault: true },
      }),
    ]);

    return res
      .status(200)
      .json({ message: "Active address updated successfully" });
  } catch (error) {
    console.error("Set Default Address Error:", error);
    return res.status(500).json({ message: "Failed to set active address" });
  }
};

// @desc    Get ONLY the user's active/default address
// @route   GET /api/user/addresses/default
export const getDefaultAddress = async (req: Request, res: Response) => {
  const { userId } = req.user!;

  try {
    let activeAddress = await prisma.address.findFirst({
      where: {
        userId,
        isDefault: true,
        isDeleted: false,
      },
    });

    if (!activeAddress) {
      activeAddress = await prisma.address.findFirst({
        where: { userId, isDeleted: false },
        orderBy: { createdAt: "desc" },
      });
    }

    return res.status(200).json(activeAddress || null);
  } catch (error) {
    console.error("Get Default Address Error:", error);
    return res.status(500).json({ message: "Failed to fetch default address" });
  }
};
