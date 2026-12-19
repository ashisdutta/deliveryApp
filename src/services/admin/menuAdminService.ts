import {
  type ItemCategory,
  type MenuModerationStatus,
  type Prisma,
} from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { parsePagination } from "../../lib/dateUtils.js";
import { recordAuditLog } from "./auditService.js";

export interface ListAdminMenuQuery {
  restaurantId: string;
  page?: unknown;
  limit?: unknown;
  search?: string;
  category?: ItemCategory;
  isVeg?: boolean;
  isAvailable?: boolean;
  moderationStatus?: MenuModerationStatus;
  sortBy?: "price" | "createdAt";
  sortOrder?: "asc" | "desc";
}

/**
 * Lists all non-deleted menu items for a restaurant (including unavailable & moderated items).
 */
export async function listAdminRestaurantMenu(query: ListAdminMenuQuery) {
  const restaurant = await prisma.restaurant.findUnique({
    where: { id: query.restaurantId },
    select: { id: true, name: true },
  });

  if (!restaurant) {
    return null;
  }

  const { page, limit, skip } = parsePagination(query.page, query.limit, 20, 100);

  const where: Prisma.MenuItemWhereInput = {
    restaurantId: query.restaurantId,
    isDeleted: false,
    ...(query.search?.trim()
      ? { name: { contains: query.search.trim(), mode: "insensitive" } }
      : {}),
    ...(query.category ? { category: query.category } : {}),
    ...(query.isVeg !== undefined ? { isVeg: query.isVeg } : {}),
    ...(query.isAvailable !== undefined ? { isAvailable: query.isAvailable } : {}),
    ...(query.moderationStatus
      ? { moderationStatus: query.moderationStatus }
      : {}),
  };

  const sortBy = query.sortBy === "price" ? "price" : "createdAt";
  const sortOrder = query.sortOrder === "asc" ? "asc" : "desc";

  const [items, total] = await Promise.all([
    prisma.menuItem.findMany({
      where,
      orderBy: { [sortBy]: sortOrder },
      skip,
      take: limit,
      select: {
        id: true,
        name: true,
        description: true,
        imageUrl: true,
        price: true,
        category: true,
        isVeg: true,
        isAvailable: true,
        moderationStatus: true,
        moderationReason: true,
        moderatedBy: true,
        moderatedAt: true,
        createdAt: true,
        updatedAt: true,
      },
    }),
    prisma.menuItem.count({ where }),
  ]);

  return {
    restaurant,
    items,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
}

/**
 * Disables or restores a menu item without altering restaurant-owned price, description, or isAvailable.
 */
export async function moderateAdminMenuItem(params: {
  menuItemId: string;
  adminId: string;
  action: "DISABLE" | "RESTORE";
  reason?: string;
}) {
  const { menuItemId, adminId, action, reason } = params;

  const existing = await prisma.menuItem.findFirst({
    where: { id: menuItemId, isDeleted: false },
  });

  if (!existing) {
    return { statusCode: 404 as const, error: "Menu item not found" };
  }

  const targetStatus: MenuModerationStatus =
    action === "DISABLE" ? "DISABLED" : "ACTIVE";

  if (existing.moderationStatus === targetStatus) {
    return {
      statusCode: 200 as const,
      idempotent: true,
      menuItem: existing,
    };
  }

  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    const item = await tx.menuItem.update({
      where: { id: menuItemId },
      data: {
        moderationStatus: targetStatus,
        moderationReason: action === "DISABLE" ? (reason ?? null) : null,
        moderatedBy: adminId,
        moderatedAt: now,
      },
    });

    await recordAuditLog(tx, {
      adminId,
      action:
        action === "DISABLE" ? "MENU_ITEM_DISABLED" : "MENU_ITEM_RESTORED",
      resourceType: "MENU_ITEM",
      resourceId: menuItemId,
      previousValue: { moderationStatus: existing.moderationStatus },
      newValue: { moderationStatus: targetStatus },
      reason: reason ?? null,
    });

    return item;
  });

  return {
    statusCode: 200 as const,
    idempotent: false,
    menuItem: updated,
  };
}
