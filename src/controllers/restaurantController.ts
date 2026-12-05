import { type Request, type Response } from "express";
import { prisma } from "../lib/prisma.js";
import {
  createRestaurantSchema,
  addItemSchema,
  updateItemSchema,
  restaurantApprovalSchema,
} from "../types/types.js";
import { ItemCategory } from "@prisma/client";

export const addRestaurant = async (req: Request, res: Response) => {
  const userId = req.user?.userId;

  if (!userId) {
    return res.status(401).json({ message: "Unauthorized" });
  }

  const result = createRestaurantSchema.safeParse(req.body);
  if (!result.success) {
    return res.status(400).json({
      message: result.error.issues[0]?.message || "Invalid inputs",
      errors: result.error.issues,
    });
  }

  const {
    name,
    description,
    street,
    city,
    state,
    zipCode,
    latitude,
    longitude,
    imageUrl,
  } = result.data;

  try {
    const newRestaurant = await prisma.restaurant.create({
      data: {
        name,
        description: description ?? null,
        imageUrl: imageUrl ?? null,
        ownerId: userId,
        address: {
          create: {
            street,
            city: city.trim(),
            state: state.trim(),
            zipCode: zipCode.trim(),
            latitude,
            longitude,
          },
        },
      },
      include: {
        address: true,
      },
    });

    return res
      .status(201)
      .json({ message: "Restaurant created successfully", newRestaurant });
  } catch (error) {
    if (error instanceof Error) {
      return res.status(400).json({ message: error.message });
    }
    return res.status(500).json({ message: "Failed to create restaurant" });
  }
};

export const addItem = async (req: Request, res: Response) => {
  const userId = req.user?.userId;
  const userRole = req.user?.role;

  if (!userId) {
    return res.status(401).json({ message: "Unauthorized" });
  }

  const result = addItemSchema.safeParse(req.body);
  if (!result.success) {
    return res.status(400).json({
      message: result.error.issues[0]?.message || "Invalid inputs",
      errors: result.error.issues,
    });
  }
  const {
    name,
    description,
    price,
    imageUrl,
    category,
    restaurantId,
    isAvailable,
    isVeg,
  } = result.data;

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

    const newItem = await prisma.menuItem.create({
      data: {
        name,
        description: description ?? null,
        price,
        imageUrl: imageUrl ?? null,
        category,
        restaurantId,
        isAvailable,
        isVeg,
      },
    });

    return res
      .status(201)
      .json({ message: "Item created successfully", newItem });
  } catch (error) {
    if (error instanceof Error) {
      return res.status(400).json({ message: error.message });
    }
    return res.status(500).json({ message: "Failed to create Item" });
  }
};

export const deleteItem = async (req: Request, res: Response) => {
  const userId = req.user?.userId;
  const userRole = req.user?.role;
  const itemId = req.params.id as string;
  if (!userId) {
    return res.status(401).json({ message: "Unauthorized" });
  }

  try {
    const existingItem = await prisma.menuItem.findFirst({
      where: { id: itemId, isDeleted: false },
      include: { restaurant: true },
    });

    if (!existingItem) {
      return res.status(404).json({ message: "Item not found" });
    }

    if (
      existingItem.restaurant.ownerId !== userId &&
      userRole !== "SUPER_ADMIN"
    ) {
      return res
        .status(403)
        .json({ message: "You do not have permission to delete this item" });
    }

    await prisma.menuItem.update({
      where: { id: itemId },
      data: { isDeleted: true, isAvailable: false },
    });

    return res.status(200).json({ message: "Item deleted successfully" });
  } catch (error) {
    return res.status(500).json({ message: "Failed to delete Item" });
  }
};

/**
 * Fetches all menu items for a specific restaurant.
 * Route: GET /api/restaurant/:id/items
 * Optional Query: ?category=PIZZA
 */
export const itemList = async (req: Request, res: Response) => {
  const userId = req.user?.userId;
  if (!userId) {
    return res.status(401).json({ message: "Unauthorized" });
  }

  const restaurantId = req.params.id;
  const categoryQuery = req.query.category as string | undefined;

  try {
    const filter: any = {
      restaurantId: restaurantId,
      isDeleted: false,
    };

    if (categoryQuery) {
      const isValidCategory = Object.values(ItemCategory).includes(
        categoryQuery as ItemCategory
      );

      if (isValidCategory) {
        filter.category = categoryQuery as ItemCategory;
      } else {
        return res.status(400).json({
          message: `Invalid category. Allowed values: ${Object.values(
            ItemCategory
          ).join(", ")}`,
        });
      }
    }

    const items = await prisma.menuItem.findMany({
      where: filter,
      orderBy: {
        name: "asc",
      },
    });

    return res.status(200).json({
      success: true,
      count: items.length,
      restaurantId,
      items,
    });
  } catch (error) {
    console.error("Error fetching items:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
};

// @desc    Toggle Restaurant Open/Close status
// @route   PATCH /api/restaurant/:id/toggle-status
export const toggleRestaurantStatus = async (req: Request, res: Response) => {
  const userId = req.user?.userId;
  const userRole = req.user?.role;
  const restaurantId = req.params.id as string;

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

    const updatedRestaurant = await prisma.restaurant.update({
      where: { id: restaurantId },
      data: { isOpen: !restaurant.isOpen },
    });

    return res.status(200).json({
      message: updatedRestaurant.isOpen
        ? "Restaurant is now OPEN"
        : "Restaurant is now CLOSED",
      isOpen: updatedRestaurant.isOpen,
    });
  } catch (error) {
    return res
      .status(500)
      .json({ message: "Failed to update restaurant status" });
  }
};

// @desc    Update a Menu Item (Price, Stock, Details)
// @route   PATCH /api/restaurant/item/:id
export const updateItem = async (req: Request, res: Response) => {
  const userId = req.user?.userId;
  const userRole = req.user?.role;
  const itemId = req.params.id as string;

  if (!userId) return res.status(401).json({ message: "Unauthorized" });

  const validation = updateItemSchema.safeParse(req.body);
  if (!validation.success) {
    return res.status(400).json({
      message: validation.error.issues[0]?.message || "Invalid item data",
      errors: validation.error.issues,
    });
  }

  const { price, isAvailable, isVeg, name, description, imageUrl, category } =
    validation.data;

  try {
    const existingItem = await prisma.menuItem.findFirst({
      where: { id: itemId, isDeleted: false },
      include: { restaurant: true },
    });

    if (
      !existingItem ||
      (existingItem.restaurant.ownerId !== userId && userRole !== "SUPER_ADMIN")
    ) {
      return res
        .status(403)
        .json({ message: "Item not found or you don't have permission" });
    }

    const updatedItem = await prisma.menuItem.update({
      where: { id: itemId },
      data: {
        ...(price !== undefined && { price }),
        ...(isAvailable !== undefined && { isAvailable }),
        ...(isVeg !== undefined && { isVeg }),
        ...(name !== undefined && { name }),
        ...(description !== undefined && { description }),
        ...(imageUrl !== undefined && { imageUrl }),
        ...(category !== undefined && { category }),
      },
    });

    return res.status(200).json({
      message: "Item updated successfully",
      updatedItem,
    });
  } catch (error) {
    return res.status(500).json({ message: "Failed to update item" });
  }
};

// @desc    Get all restaurants owned by the current user (or all for SUPER_ADMIN)
// @route   GET /api/restaurant/my-restaurants
export const getMyRestaurants = async (req: Request, res: Response) => {
  const userId = req.user?.userId;
  const userRole = req.user?.role;

  if (!userId) return res.status(401).json({ message: "Unauthorized" });

  try {
    const restaurants = await prisma.restaurant.findMany({
      where: userRole === "SUPER_ADMIN" ? {} : { ownerId: userId },
      include: { address: true },
      orderBy: { createdAt: "desc" },
    });

    res.status(200).json({ success: true, data: restaurants });
  } catch (error) {
    res
      .status(500)
      .json({ success: false, message: "Failed to fetch your restaurants" });
  }
};

// @desc    Get single restaurant owned by current user / SUPER_ADMIN (includes approval status)
// @route   GET /api/restaurant/owner/:id
export const getOwnerRestaurantById = async (req: Request, res: Response) => {
  const userId = req.user?.userId;
  const userRole = req.user?.role;
  const restaurantId = req.params.id as string;

  if (!userId) return res.status(401).json({ message: "Unauthorized" });

  try {
    const restaurant = await prisma.restaurant.findUnique({
      where: { id: restaurantId },
      include: { address: true },
    });

    if (!restaurant) {
      return res.status(404).json({ success: false, message: "Restaurant not found" });
    }

    if (restaurant.ownerId !== userId && userRole !== "SUPER_ADMIN") {
      return res.status(403).json({ success: false, message: "Forbidden" });
    }

    return res.status(200).json({ success: true, data: restaurant });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Failed to fetch restaurant" });
  }
};

// @desc    Super Admin: list pending/all restaurants for approval
// @route   GET /api/restaurant/pending
export const getPendingRestaurants = async (_req: Request, res: Response) => {
  try {
    const restaurants = await prisma.restaurant.findMany({
      where: { status: "PENDING" },
      include: { address: true },
      orderBy: { createdAt: "asc" },
    });
    return res.status(200).json({ success: true, data: restaurants });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Failed to fetch pending restaurants" });
  }
};

// @desc    Super Admin: approve, reject, or suspend a restaurant
// @route   PATCH /api/restaurant/:id/approval
export const updateRestaurantApproval = async (req: Request, res: Response) => {
  const restaurantId = req.params.id as string;
  const validation = restaurantApprovalSchema.safeParse(req.body);
  if (!validation.success) {
    return res.status(400).json({
      message: validation.error.issues[0]?.message || "Invalid approval status",
    });
  }

  const { status } = validation.data;

  try {
    const existing = await prisma.restaurant.findUnique({
      where: { id: restaurantId },
    });

    if (!existing) {
      return res.status(404).json({ message: "Restaurant not found" });
    }

    const updated = await prisma.restaurant.update({
      where: { id: restaurantId },
      data: {
        status,
        isVerified: status === "APPROVED",
      },
    });

    return res.status(200).json({
      success: true,
      message: `Restaurant status updated to ${status}`,
      restaurant: updated,
    });
  } catch (error) {
    return res.status(500).json({ message: "Failed to update restaurant approval" });
  }
};
