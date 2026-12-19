import { type Request, type Response } from "express";
import { ItemCategory, MenuModerationStatus } from "@prisma/client";
import {
  listAdminRestaurantMenu,
  moderateAdminMenuItem,
} from "../../services/admin/menuAdminService.js";
import { adminMenuModerationSchema } from "../../types/adminTypes.js";

/**
 * GET /api/admin/restaurants/:id/menu-items
 */
export const getRestaurantMenuItems = async (req: Request, res: Response) => {
  const restaurantId = req.params.id as string;

  const categoryParam =
    typeof req.query.category === "string" ? req.query.category : undefined;
  if (
    categoryParam &&
    !Object.values(ItemCategory).includes(categoryParam as ItemCategory)
  ) {
    return res.status(400).json({
      success: false,
      message: `Invalid category. Allowed: ${Object.values(ItemCategory).join(", ")}`,
    });
  }

  const moderationParam =
    typeof req.query.moderationStatus === "string"
      ? req.query.moderationStatus
      : undefined;
  if (
    moderationParam &&
    !Object.values(MenuModerationStatus).includes(
      moderationParam as MenuModerationStatus
    )
  ) {
    return res.status(400).json({
      success: false,
      message: `Invalid moderationStatus. Allowed: ${Object.values(MenuModerationStatus).join(", ")}`,
    });
  }

  let isVeg: boolean | undefined;
  if (req.query.isVeg === "true") isVeg = true;
  else if (req.query.isVeg === "false") isVeg = false;
  else if (req.query.isVeg !== undefined) {
    return res
      .status(400)
      .json({ success: false, message: "isVeg must be 'true' or 'false'" });
  }

  let isAvailable: boolean | undefined;
  if (req.query.isAvailable === "true") isAvailable = true;
  else if (req.query.isAvailable === "false") isAvailable = false;
  else if (req.query.isAvailable !== undefined) {
    return res.status(400).json({
      success: false,
      message: "isAvailable must be 'true' or 'false'",
    });
  }

  const sortBy = req.query.sortBy === "price" ? "price" : "createdAt";
  const sortOrder = req.query.sortOrder === "asc" ? "asc" : "desc";

  try {
    const result = await listAdminRestaurantMenu({
      restaurantId,
      page: req.query.page,
      limit: req.query.limit,
      ...(typeof req.query.search === "string" && { search: req.query.search }),
      ...(categoryParam && { category: categoryParam as ItemCategory }),
      ...(isVeg !== undefined && { isVeg }),
      ...(isAvailable !== undefined && { isAvailable }),
      ...(moderationParam && {
        moderationStatus: moderationParam as MenuModerationStatus,
      }),
      sortBy,
      sortOrder,
    });

    if (!result) {
      return res
        .status(404)
        .json({ success: false, message: "Restaurant not found" });
    }

    return res.status(200).json({
      success: true,
      restaurant: result.restaurant,
      data: result.items,
      pagination: result.pagination,
    });
  } catch (error) {
    console.error("Admin List Menu Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch restaurant menu items",
    });
  }
};

/**
 * PATCH /api/admin/menu-items/:id/moderation
 */
export const moderateMenuItem = async (req: Request, res: Response) => {
  const adminId = req.user?.userId;
  if (!adminId) {
    return res.status(401).json({ success: false, message: "Unauthorized" });
  }

  const validation = adminMenuModerationSchema.safeParse(req.body);
  if (!validation.success) {
    return res.status(400).json({
      success: false,
      message:
        validation.error.issues[0]?.message || "Invalid moderation payload",
      errors: validation.error.issues,
    });
  }

  const menuItemId = req.params.id as string;
  const { action, reason } = validation.data;

  try {
    const result = await moderateAdminMenuItem({
      menuItemId,
      adminId,
      action,
      ...(reason !== undefined && { reason }),
    });

    if ("error" in result) {
      return res
        .status(result.statusCode)
        .json({ success: false, message: result.error });
    }

    return res.status(200).json({
      success: true,
      idempotent: result.idempotent,
      message:
        action === "DISABLE"
          ? "Menu item disabled by administrator"
          : "Menu item restored by administrator",
      data: result.menuItem,
    });
  } catch (error) {
    console.error("Admin Moderate Menu Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to moderate menu item",
    });
  }
};
