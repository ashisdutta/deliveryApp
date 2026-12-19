import { type Request, type Response } from "express";
import { type Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { parsePagination } from "../../lib/dateUtils.js";

/**
 * GET /api/admin/restaurant-owners
 * Read-only directory of restaurant owners with search and pagination.
 */
export const listRestaurantOwners = async (req: Request, res: Response) => {
  const { page, limit, skip } = parsePagination(
    req.query.page,
    req.query.limit,
    20,
    100
  );
  const search =
    typeof req.query.search === "string" ? req.query.search.trim() : "";

  const where: Prisma.UserWhereInput = {
    role: "RESTAURANT_OWNER",
    ...(search
      ? {
          OR: [
            { name: { contains: search, mode: "insensitive" } },
            { phone: { contains: search, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  try {
    const [owners, total] = await Promise.all([
      prisma.user.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
        select: {
          id: true,
          name: true,
          phone: true,
          createdAt: true,
        },
      }),
      prisma.user.count({ where }),
    ]);

    const ownerIds = owners.map((o) => o.id);
    const restaurants =
      ownerIds.length > 0
        ? await prisma.restaurant.findMany({
            where: { ownerId: { in: ownerIds } },
            select: {
              id: true,
              name: true,
              ownerId: true,
              status: true,
              isVerified: true,
              isOpen: true,
            },
            orderBy: { createdAt: "desc" },
          })
        : [];

    const byOwner = new Map<string, typeof restaurants>();
    for (const r of restaurants) {
      const list = byOwner.get(r.ownerId) ?? [];
      list.push(r);
      byOwner.set(r.ownerId, list);
    }

    const data = owners.map((o) => ({
      ...o,
      restaurants: (byOwner.get(o.id) ?? []).map(
        ({ ownerId: _ownerId, ...rest }) => rest
      ),
    }));

    return res.status(200).json({
      success: true,
      data,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    console.error("Admin List Owners Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch restaurant owners",
    });
  }
};

/**
 * GET /api/admin/restaurant-owners/:id
 * Read-only owner details with associated restaurants.
 */
export const getRestaurantOwnerById = async (req: Request, res: Response) => {
  const ownerId = req.params.id as string;

  try {
    const owner = await prisma.user.findFirst({
      where: { id: ownerId, role: "RESTAURANT_OWNER" },
      select: {
        id: true,
        name: true,
        phone: true,
        role: true,
        createdAt: true,
      },
    });

    if (!owner) {
      return res
        .status(404)
        .json({ success: false, message: "Restaurant owner not found" });
    }

    const restaurants = await prisma.restaurant.findMany({
      where: { ownerId },
      select: {
        id: true,
        name: true,
        status: true,
        isVerified: true,
        isOpen: true,
        createdAt: true,
        address: {
          select: { city: true, state: true },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    return res.status(200).json({
      success: true,
      data: {
        ...owner,
        restaurants,
      },
    });
  } catch (error) {
    console.error("Admin Get Owner Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch restaurant owner details",
    });
  }
};
