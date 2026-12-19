import { type Request, type Response } from "express";
import { ApprovalStatus } from "@prisma/client";
import {
  getAdminRestaurantById,
  listAdminRestaurants,
  reviewRestaurantDocument,
  updateAdminRestaurantApproval,
} from "../../services/admin/restaurantAdminService.js";
import {
  adminDocumentReviewSchema,
  adminRestaurantApprovalSchema,
} from "../../types/adminTypes.js";
import { prisma } from "../../lib/prisma.js";

/**
 * GET /api/admin/restaurants
 */
export const getRestaurants = async (req: Request, res: Response) => {
  const statusParam =
    typeof req.query.status === "string" ? req.query.status : undefined;
  if (
    statusParam &&
    !Object.values(ApprovalStatus).includes(statusParam as ApprovalStatus)
  ) {
    return res.status(400).json({
      success: false,
      message: `Invalid status. Allowed: ${Object.values(ApprovalStatus).join(", ")}`,
    });
  }

  let isOpen: boolean | undefined;
  if (req.query.isOpen === "true") isOpen = true;
  else if (req.query.isOpen === "false") isOpen = false;
  else if (req.query.isOpen !== undefined) {
    return res.status(400).json({
      success: false,
      message: "isOpen must be 'true' or 'false'",
    });
  }

  const sortBy = req.query.sortBy === "name" ? "name" : "createdAt";
  const sortOrder = req.query.sortOrder === "asc" ? "asc" : "desc";

  try {
    const result = await listAdminRestaurants({
      page: req.query.page,
      limit: req.query.limit,
      ...(typeof req.query.search === "string" && { search: req.query.search }),
      ...(typeof req.query.ownerSearch === "string" && {
        ownerSearch: req.query.ownerSearch,
      }),
      ...(typeof req.query.city === "string" && { city: req.query.city }),
      ...(statusParam && { status: statusParam as ApprovalStatus }),
      ...(isOpen !== undefined && { isOpen }),
      sortBy,
      sortOrder,
    });

    return res.status(200).json({
      success: true,
      data: result.items,
      pagination: result.pagination,
    });
  } catch (error) {
    console.error("Admin List Restaurants Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch restaurants",
    });
  }
};

/**
 * GET /api/admin/restaurants/:id
 */
export const getRestaurantById = async (req: Request, res: Response) => {
  const restaurantId = req.params.id as string;

  try {
    const restaurant = await getAdminRestaurantById(restaurantId);
    if (!restaurant) {
      return res
        .status(404)
        .json({ success: false, message: "Restaurant not found" });
    }

    return res.status(200).json({
      success: true,
      data: restaurant,
    });
  } catch (error) {
    console.error("Admin Get Restaurant Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch restaurant details",
    });
  }
};

/**
 * PATCH /api/admin/restaurants/:id/approval
 */
export const updateRestaurantApproval = async (req: Request, res: Response) => {
  const adminId = req.user?.userId;
  if (!adminId) {
    return res.status(401).json({ success: false, message: "Unauthorized" });
  }

  const validation = adminRestaurantApprovalSchema.safeParse(req.body);
  if (!validation.success) {
    return res.status(400).json({
      success: false,
      message: validation.error.issues[0]?.message || "Invalid approval payload",
      errors: validation.error.issues,
    });
  }

  const restaurantId = req.params.id as string;
  const { status, reason } = validation.data;

  try {
    const result = await updateAdminRestaurantApproval({
      restaurantId,
      adminId,
      newStatus: status,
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
      message: result.idempotent
        ? `Restaurant is already ${status}`
        : `Restaurant status updated to ${status}`,
      data: result.restaurant,
    });
  } catch (error) {
    console.error("Admin Update Approval Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to update restaurant approval",
    });
  }
};

/**
 * GET /api/admin/restaurants/:id/documents
 */
export const getRestaurantDocuments = async (req: Request, res: Response) => {
  const restaurantId = req.params.id as string;

  try {
    const restaurant = await prisma.restaurant.findUnique({
      where: { id: restaurantId },
      select: { id: true },
    });
    if (!restaurant) {
      return res
        .status(404)
        .json({ success: false, message: "Restaurant not found" });
    }

    const documents = await prisma.restaurantDocument.findMany({
      where: { restaurantId },
      orderBy: { createdAt: "desc" },
    });

    return res.status(200).json({
      success: true,
      data: documents,
    });
  } catch (error) {
    console.error("Admin Get Documents Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch restaurant documents",
    });
  }
};

/**
 * PATCH /api/admin/restaurants/:id/documents/:documentId/review
 */
export const reviewDocument = async (req: Request, res: Response) => {
  const adminId = req.user?.userId;
  if (!adminId) {
    return res.status(401).json({ success: false, message: "Unauthorized" });
  }

  const validation = adminDocumentReviewSchema.safeParse(req.body);
  if (!validation.success) {
    return res.status(400).json({
      success: false,
      message: validation.error.issues[0]?.message || "Invalid review payload",
      errors: validation.error.issues,
    });
  }

  const restaurantId = req.params.id as string;
  const documentId = req.params.documentId as string;

  try {
    const result = await reviewRestaurantDocument({
      restaurantId,
      documentId,
      adminId,
      status: validation.data.status,
      ...(validation.data.reason !== undefined && {
        reason: validation.data.reason,
      }),
    });

    if ("error" in result) {
      return res
        .status(result.statusCode)
        .json({ success: false, message: result.error });
    }

    return res.status(200).json({
      success: true,
      idempotent: result.idempotent,
      message: `Document ${validation.data.status.toLowerCase()}`,
      data: result.document,
    });
  } catch (error) {
    console.error("Admin Review Document Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to review verification document",
    });
  }
};
