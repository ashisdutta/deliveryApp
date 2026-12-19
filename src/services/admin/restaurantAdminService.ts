import { type ApprovalStatus, type Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { parsePagination } from "../../lib/dateUtils.js";
import { recordAuditLog } from "./auditService.js";

export interface ListRestaurantsQuery {
  page?: unknown;
  limit?: unknown;
  search?: string;
  ownerSearch?: string;
  city?: string;
  status?: ApprovalStatus;
  isOpen?: boolean;
  sortBy?: "createdAt" | "name";
  sortOrder?: "asc" | "desc";
}

const VALID_APPROVAL_TRANSITIONS: Record<ApprovalStatus, ApprovalStatus[]> = {
  PENDING: ["APPROVED", "REJECTED"],
  APPROVED: ["SUSPENDED"],
  REJECTED: [], // Transitions to PENDING only via owner resubmission
  SUSPENDED: ["APPROVED"],
};

const APPROVAL_AUDIT_ACTIONS: Record<string, string> = {
  "PENDING->APPROVED": "RESTAURANT_APPROVED",
  "PENDING->REJECTED": "RESTAURANT_REJECTED",
  "APPROVED->SUSPENDED": "RESTAURANT_SUSPENDED",
  "SUSPENDED->APPROVED": "RESTAURANT_REINSTATED",
};

/**
 * Lists restaurants for Super Admin with server-side pagination, search, filters, and sorting.
 */
export async function listAdminRestaurants(query: ListRestaurantsQuery) {
  const { page, limit, skip } = parsePagination(query.page, query.limit, 20, 100);

  let matchingOwnerIds: string[] | undefined;
  const ownerQuery = query.ownerSearch?.trim();
  const generalSearch = query.search?.trim();

  if (ownerQuery) {
    const owners = await prisma.user.findMany({
      where: {
        OR: [
          { name: { contains: ownerQuery, mode: "insensitive" } },
          { phone: { contains: ownerQuery, mode: "insensitive" } },
        ],
      },
      select: { id: true },
      take: 200,
    });
    matchingOwnerIds = owners.map((o) => o.id);
    if (matchingOwnerIds.length === 0) {
      return {
        items: [],
        pagination: { page, limit, total: 0, totalPages: 0 },
      };
    }
  } else if (generalSearch) {
    const owners = await prisma.user.findMany({
      where: {
        OR: [
          { name: { contains: generalSearch, mode: "insensitive" } },
          { phone: { contains: generalSearch, mode: "insensitive" } },
        ],
      },
      select: { id: true },
      take: 200,
    });
    if (owners.length > 0) {
      matchingOwnerIds = owners.map((o) => o.id);
    }
  }

  const where: Prisma.RestaurantWhereInput = {
    ...(query.status ? { status: query.status } : {}),
    ...(query.isOpen !== undefined ? { isOpen: query.isOpen } : {}),
    ...(query.city
      ? {
          address: {
            city: { equals: query.city.trim(), mode: "insensitive" },
          },
        }
      : {}),
    ...(ownerQuery && matchingOwnerIds
      ? { ownerId: { in: matchingOwnerIds } }
      : {}),
    ...(generalSearch && !ownerQuery
      ? {
          OR: [
            { name: { contains: generalSearch, mode: "insensitive" } },
            ...(matchingOwnerIds ? [{ ownerId: { in: matchingOwnerIds } }] : []),
          ],
        }
      : {}),
  };

  const sortBy = query.sortBy === "name" ? "name" : "createdAt";
  const sortOrder = query.sortOrder === "asc" ? "asc" : "desc";

  const [restaurants, total] = await Promise.all([
    prisma.restaurant.findMany({
      where,
      orderBy: { [sortBy]: sortOrder },
      skip,
      take: limit,
      include: {
        address: {
          select: {
            id: true,
            street: true,
            city: true,
            state: true,
            zipCode: true,
            country: true,
          },
        },
        _count: {
          select: {
            menuItems: { where: { isDeleted: false } },
          },
        },
      },
    }),
    prisma.restaurant.count({ where }),
  ]);

  const ownerIds = [...new Set(restaurants.map((r) => r.ownerId))];
  const owners =
    ownerIds.length > 0
      ? await prisma.user.findMany({
          where: { id: { in: ownerIds } },
          select: { id: true, name: true, phone: true },
        })
      : [];
  const ownerMap = new Map(owners.map((o) => [o.id, o]));

  const items = restaurants.map((r) => ({
    id: r.id,
    name: r.name,
    imageUrl: r.imageUrl,
    city: r.address?.city ?? null,
    address: r.address,
    owner: ownerMap.get(r.ownerId) ?? null,
    status: r.status,
    isVerified: r.isVerified,
    isOpen: r.isOpen,
    menuItemCount: r._count.menuItems,
    createdAt: r.createdAt,
  }));

  return {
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
 * Fetches full restaurant details for Super Admin inspection.
 */
export async function getAdminRestaurantById(restaurantId: string) {
  const restaurant = await prisma.restaurant.findUnique({
    where: { id: restaurantId },
    include: {
      address: true,
      statusHistory: {
        orderBy: { createdAt: "desc" },
        take: 50,
      },
      documents: {
        orderBy: { createdAt: "desc" },
      },
    },
  });

  if (!restaurant) {
    return null;
  }

  const [
    owner,
    totalMenuItems,
    availableMenuItems,
    moderatedMenuItems,
  ] = await Promise.all([
    prisma.user.findUnique({
      where: { id: restaurant.ownerId },
      select: { id: true, name: true, phone: true, role: true, createdAt: true },
    }),
    prisma.menuItem.count({
      where: { restaurantId, isDeleted: false },
    }),
    prisma.menuItem.count({
      where: {
        restaurantId,
        isDeleted: false,
        isAvailable: true,
        moderationStatus: "ACTIVE",
      },
    }),
    prisma.menuItem.count({
      where: {
        restaurantId,
        isDeleted: false,
        moderationStatus: "DISABLED",
      },
    }),
  ]);

  return {
    id: restaurant.id,
    name: restaurant.name,
    description: restaurant.description,
    imageUrl: restaurant.imageUrl,
    rating: restaurant.rating,
    eta: restaurant.eta,
    offer: restaurant.offer,
    badge: restaurant.badge,
    status: restaurant.status,
    isVerified: restaurant.isVerified,
    isOpen: restaurant.isOpen,
    reviewedBy: restaurant.reviewedBy,
    reviewedAt: restaurant.reviewedAt,
    rejectionReason: restaurant.rejectionReason,
    suspensionReason: restaurant.suspensionReason,
    createdAt: restaurant.createdAt,
    updatedAt: restaurant.updatedAt,
    address: restaurant.address,
    owner: owner ?? null,
    menuSummary: {
      total: totalMenuItems,
      available: availableMenuItems,
      unavailable: totalMenuItems - availableMenuItems,
      moderated: moderatedMenuItems,
    },
    statusHistory: restaurant.statusHistory,
    documents: restaurant.documents,
  };
}

/**
 * Transitions a restaurant's approval status with state-machine validation,
 * status history, and atomic audit logging.
 */
export async function updateAdminRestaurantApproval(params: {
  restaurantId: string;
  adminId: string;
  newStatus: "APPROVED" | "REJECTED" | "SUSPENDED";
  reason?: string;
}) {
  const { restaurantId, adminId, newStatus, reason } = params;

  const existing = await prisma.restaurant.findUnique({
    where: { id: restaurantId },
  });

  if (!existing) {
    return { statusCode: 404 as const, error: "Restaurant not found" };
  }

  // Idempotent repeat request handling
  if (existing.status === newStatus) {
    return {
      statusCode: 200 as const,
      idempotent: true,
      restaurant: existing,
    };
  }

  const allowed = VALID_APPROVAL_TRANSITIONS[existing.status] ?? [];
  if (!allowed.includes(newStatus)) {
    return {
      statusCode: 400 as const,
      error: `Invalid approval transition from ${existing.status} to ${newStatus}`,
    };
  }

  const now = new Date();
  const auditAction =
    APPROVAL_AUDIT_ACTIONS[`${existing.status}->${newStatus}`] ??
    "RESTAURANT_STATUS_CHANGED";

  const updated = await prisma.$transaction(async (tx) => {
    const restaurant = await tx.restaurant.update({
      where: { id: restaurantId },
      data: {
        status: newStatus,
        isVerified: newStatus === "APPROVED",
        reviewedBy: adminId,
        reviewedAt: now,
        rejectionReason: newStatus === "REJECTED" ? (reason ?? null) : null,
        suspensionReason: newStatus === "SUSPENDED" ? (reason ?? null) : null,
      },
    });

    await tx.restaurantStatusHistory.create({
      data: {
        restaurantId,
        previousStatus: existing.status,
        newStatus,
        reason: reason ?? null,
        changedBy: adminId,
      },
    });

    await recordAuditLog(tx, {
      adminId,
      action: auditAction,
      resourceType: "RESTAURANT",
      resourceId: restaurantId,
      previousValue: { status: existing.status, isVerified: existing.isVerified },
      newValue: { status: newStatus, isVerified: newStatus === "APPROVED" },
      reason: reason ?? null,
    });

    return restaurant;
  });

  return {
    statusCode: 200 as const,
    idempotent: false,
    restaurant: updated,
  };
}

/**
 * Reviews a restaurant verification document (APPROVED or REJECTED) atomically with audit log.
 */
export async function reviewRestaurantDocument(params: {
  restaurantId: string;
  documentId: string;
  adminId: string;
  status: "APPROVED" | "REJECTED";
  reason?: string;
}) {
  const { restaurantId, documentId, adminId, status, reason } = params;

  const doc = await prisma.restaurantDocument.findFirst({
    where: { id: documentId, restaurantId },
  });

  if (!doc) {
    return { statusCode: 404 as const, error: "Verification document not found" };
  }

  if (doc.reviewStatus === status) {
    return { statusCode: 200 as const, idempotent: true, document: doc };
  }

  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    const updatedDoc = await tx.restaurantDocument.update({
      where: { id: documentId },
      data: {
        reviewStatus: status,
        reviewReason: status === "REJECTED" ? (reason ?? null) : null,
        reviewedBy: adminId,
        reviewedAt: now,
      },
    });

    await recordAuditLog(tx, {
      adminId,
      action: status === "APPROVED" ? "DOCUMENT_APPROVED" : "DOCUMENT_REJECTED",
      resourceType: "RESTAURANT_DOCUMENT",
      resourceId: documentId,
      previousValue: { reviewStatus: doc.reviewStatus },
      newValue: { reviewStatus: status },
      reason: reason ?? null,
    });

    return updatedDoc;
  });

  return { statusCode: 200 as const, idempotent: false, document: updated };
}
