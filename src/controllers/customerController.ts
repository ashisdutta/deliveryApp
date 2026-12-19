import type { Request, Response } from "express";
import { prisma } from "../lib/prisma.js";
import { ItemCategory } from "@prisma/client";
import { calculateHaversineDistance } from "../lib/priceCalculator.js";

// @desc    Get all open and approved restaurants filtered by city
// @route   GET /api/customer/restaurants
export const getAllRestaurants = async (req: Request, res: Response) => {
  try {
    const { city, lat, lng } = req.query;

    if (!city || typeof city !== "string" || !city.trim()) {
      return res.status(200).json({
        success: true,
        restaurants: [],
        message: "City parameter is missing. Feed restricted.",
      });
    }

    const userLat = typeof lat === "string" ? parseFloat(lat) : NaN;
    const userLng = typeof lng === "string" ? parseFloat(lng) : NaN;
    const hasCoords = !Number.isNaN(userLat) && !Number.isNaN(userLng);

    const restaurants = await prisma.restaurant.findMany({
      where: {
        isOpen: true,
        isVerified: true,
        status: "APPROVED",
        address: {
          city: {
            equals: city.trim(),
            mode: "insensitive",
          },
        },
      },
      include: {
        address: true,
      },
    });

    const enriched = restaurants.map((r) => {
      let distanceKm: number | null = null;
      if (
        hasCoords &&
        r.address?.latitude != null &&
        r.address?.longitude != null
      ) {
        distanceKm = parseFloat(
          calculateHaversineDistance(
            userLat,
            userLng,
            r.address.latitude,
            r.address.longitude
          ).toFixed(1)
        );
      }
      return { ...r, distanceKm };
    });

    res.status(200).json({ success: true, restaurants: enriched });
  } catch (error: any) {
    console.error("Error inside getAllRestaurants controller:", error);
    res.status(500).json({
      success: false,
      message: "Failed to fetch restaurants",
      error: error.message,
    });
  }
};

// @desc    Get a single verified/approved restaurant with its available menu items
// @route   GET /api/customer/restaurants/:id
export const getRestaurantById = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const restaurant = await prisma.restaurant.findFirst({
      where: {
        id: String(id),
        isVerified: true,
        status: "APPROVED",
      },
      include: {
        address: true,
        menuItems: {
          where: {
            isDeleted: false,
            isAvailable: true,
            moderationStatus: "ACTIVE",
          },
        },
      },
    });

    if (!restaurant) {
      return res
        .status(404)
        .json({ success: false, message: "Restaurant not found" });
    }

    res.status(200).json({ success: true, data: restaurant });
  } catch (error: any) {
    console.error("PRISMA ERROR:", error);
    res.status(500).json({
      success: false,
      message: "Internal Server Error",
      error: error.message,
    });
  }
};

// @desc    Global search for approved, open restaurants and available menu items (optionally city-scoped)
// @route   GET /api/customer/search?q=burger&city=Guwahati
export const searchMenu = async (req: Request, res: Response) => {
  try {
    const searchQuery = (req.query.q as string | undefined)?.trim();
    const city = (req.query.city as string | undefined)?.trim();

    if (!searchQuery) {
      return res
        .status(400)
        .json({ success: false, message: "Search query is required" });
    }

    const restaurantFilter: any = {
      status: "APPROVED",
      isVerified: true,
      isOpen: true,
      ...(city
        ? {
            address: {
              city: { equals: city, mode: "insensitive" },
            },
          }
        : {}),
    };

    const [restaurants, rawItems] = await Promise.all([
      prisma.restaurant.findMany({
        where: {
          name: { contains: searchQuery, mode: "insensitive" },
          ...restaurantFilter,
        },
        include: { address: true },
        take: 10,
      }),
      prisma.menuItem.findMany({
        where: {
          OR: [
            { name: { contains: searchQuery, mode: "insensitive" } },
            { description: { contains: searchQuery, mode: "insensitive" } },
          ],
          isDeleted: false,
          isAvailable: true,
          moderationStatus: "ACTIVE",
          restaurant: restaurantFilter,
        },
        include: {
          restaurant: {
            select: { name: true, id: true },
          },
        },
        take: 15,
      }),
    ]);

    const items = rawItems.map((item) => ({
      ...item,
      restaurantName: item.restaurant?.name,
    }));

    res.status(200).json({ success: true, data: { restaurants, items } });
  } catch (error: any) {
    res
      .status(500)
      .json({ success: false, message: "Search failed", error: error.message });
  }
};

// @desc    Get popular available items from open, approved restaurants
// @route   GET /api/customer/popular-items
export const getPopularItems = async (req: Request, res: Response) => {
  try {
    const city = (req.query.city as string | undefined)?.trim();

    const popularItems = await prisma.menuItem.findMany({
      where: {
        isAvailable: true,
        isDeleted: false,
        moderationStatus: "ACTIVE",
        restaurant: {
          isOpen: true,
          isVerified: true,
          status: "APPROVED",
          ...(city
            ? {
                address: {
                  city: { equals: city, mode: "insensitive" },
                },
              }
            : {}),
        },
      },
      take: 10,
      include: {
        restaurant: {
          select: { name: true, id: true },
        },
      },
    });

    res.status(200).json({ success: true, data: popularItems });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch popular items",
      error: error.message,
    });
  }
};

// @desc    Get discovery items filtered by category and active city
// @route   GET /api/customer/item?category=PIZZA&city=Guwahati
export const getCategoryItems = async (req: Request, res: Response) => {
  const { category, city } = req.query;

  try {
    const allCategories = Object.values(ItemCategory);
    if (category) {
      const isValid = allCategories.includes(category as ItemCategory);
      if (!isValid) {
        return res.status(400).json({
          success: false,
          message: `Invalid category. Please use one of: ${allCategories.join(", ")}`,
        });
      }
    }

    const trimmedCity =
      typeof city === "string" && city.trim().length > 0 ? city.trim() : null;

    let items;
    if (category && trimmedCity) {
      items = await prisma.$queryRaw`
        SELECT m.*, r.name AS "restaurantName"
        FROM "MenuItem" m
        INNER JOIN "Restaurant" r ON m."restaurantId" = r.id
        INNER JOIN "Address" a ON a."restaurantId" = r.id
        WHERE m."category" = ${category}::"ItemCategory"
          AND m."isDeleted" = false
          AND m."isAvailable" = true
          AND m."moderationStatus" = 'ACTIVE'
          AND r."isOpen" = true
          AND r."isVerified" = true
          AND r."status" = 'APPROVED'
          AND LOWER(TRIM(a."city")) = LOWER(${trimmedCity})
        ORDER BY RANDOM()
        LIMIT 20
      `;
    } else if (category) {
      items = await prisma.$queryRaw`
        SELECT m.*, r.name AS "restaurantName"
        FROM "MenuItem" m
        INNER JOIN "Restaurant" r ON m."restaurantId" = r.id
        WHERE m."category" = ${category}::"ItemCategory"
          AND m."isDeleted" = false
          AND m."isAvailable" = true
          AND m."moderationStatus" = 'ACTIVE'
          AND r."isOpen" = true
          AND r."isVerified" = true
          AND r."status" = 'APPROVED'
        ORDER BY RANDOM()
        LIMIT 20
      `;
    } else if (trimmedCity) {
      items = await prisma.$queryRaw`
        SELECT m.*, r.name AS "restaurantName"
        FROM "MenuItem" m
        INNER JOIN "Restaurant" r ON m."restaurantId" = r.id
        INNER JOIN "Address" a ON a."restaurantId" = r.id
        WHERE m."isDeleted" = false
          AND m."isAvailable" = true
          AND r."isOpen" = true
          AND r."isVerified" = true
          AND r."status" = 'APPROVED'
          AND LOWER(TRIM(a."city")) = LOWER(${trimmedCity})
        ORDER BY RANDOM()
        LIMIT 15
      `;
    } else {
      items = await prisma.$queryRaw`
        SELECT m.*, r.name AS "restaurantName"
        FROM "MenuItem" m
        INNER JOIN "Restaurant" r ON m."restaurantId" = r.id
        WHERE m."isDeleted" = false
          AND m."isAvailable" = true
          AND r."isOpen" = true
          AND r."isVerified" = true
          AND r."status" = 'APPROVED'
        ORDER BY RANDOM()
        LIMIT 15
      `;
    }

    return res.status(200).json({
      success: true,
      items,
    });
  } catch (error) {
    console.error("Discovery Error:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
};

// @desc    Get all available menu items for a specific approved restaurant
// @route   GET /api/customer/restaurants/:restaurantId/items
export const getRestaurantMenu = async (req: Request, res: Response) => {
  const { restaurantId } = req.params;

  try {
    const restaurant = await prisma.restaurant.findFirst({
      where: {
        id: restaurantId as string,
        isVerified: true,
        status: "APPROVED",
      },
      select: { id: true, name: true, isOpen: true },
    });

    if (!restaurant) {
      return res.status(404).json({
        success: false,
        message: "Restaurant not found",
      });
    }

    const rawItems = await prisma.menuItem.findMany({
      where: {
        restaurantId: restaurantId as string,
        isDeleted: false,
        isAvailable: true,
        moderationStatus: "ACTIVE",
      },
      orderBy: {
        name: "asc",
      },
    });

    const items = rawItems.map((item) => ({
      ...item,
      restaurantName: restaurant.name,
    }));

    return res.status(200).json({
      success: true,
      count: items.length,
      items,
    });
  } catch (error: any) {
    console.error("Fetch Restaurant Menu Error:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error while fetching menu",
      error: error.message,
    });
  }
};
