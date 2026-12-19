import { prisma } from "./prisma.js";

interface ItemInput {
  menuItemId: string;
  quantity: number;
  instructions?: string | undefined;
}

/**
 * Haversine formula — returns straight-line distance between two
 * lat/lon coordinates in kilometres.
 */
export function calculateHaversineDistance(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371; // Earth radius in km
  const toRad = (deg: number) => deg * (Math.PI / 180);

  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);

  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// ─── Main Calculator ──────────────────────────────────────────────────────────

export const priceCalculator = async (
  restaurantId: string,
  items: ItemInput[],
  addressId: string,
  userId?: string
) => {
  const [dbItems, restaurant, userAddress, deliverySlabs] = await Promise.all([
    prisma.menuItem.findMany({
      where: {
        id: { in: items.map((i) => i.menuItemId) },
        restaurantId,
        isDeleted: false,
        isAvailable: true,
        moderationStatus: "ACTIVE",
      },
    }),
    prisma.restaurant.findUnique({
      where: { id: restaurantId },
      include: { address: true },
    }),
    prisma.address.findFirst({
      where: {
        id: addressId,
        isDeleted: false,
        ...(userId ? { userId } : {}),
      },
    }),
    prisma.deliverySlab.findMany({
      orderBy: { minDistance: "asc" },
    }),
  ]);

  if (!restaurant) throw new Error("Restaurant not found.");
  if (!restaurant.isVerified || restaurant.status !== "APPROVED") {
    throw new Error("This restaurant is not currently accepting orders.");
  }
  if (!restaurant.isOpen) {
    throw new Error("This restaurant is currently closed.");
  }
  if (!restaurant.address) {
    throw new Error("Restaurant address not configured.");
  }
  if (!userAddress) throw new Error("Delivery address not found.");

  if (
    restaurant.address.latitude == null ||
    restaurant.address.longitude == null ||
    userAddress.latitude == null ||
    userAddress.longitude == null
  ) {
    throw new Error("Latitude/longitude missing on one or both addresses.");
  }

  const missingItems = items.filter(
    (i) => !dbItems.find((d) => d.id === i.menuItemId)
  );
  if (missingItems.length > 0) {
    throw new Error(
      `Some selected items are unavailable or out of stock.`
    );
  }

  let subTotal = 0;
  const orderItems = items.map((item) => {
    const dbItem = dbItems.find((d) => d.id === item.menuItemId)!;
    const priceAtBuy = dbItem.price;
    subTotal += priceAtBuy * item.quantity;

    return {
      menuItemId: item.menuItemId,
      quantity: item.quantity,
      priceAtBuy,
      instructions: item.instructions ?? null,
    };
  });

  const distance = calculateHaversineDistance(
    restaurant.address.latitude,
    restaurant.address.longitude,
    userAddress.latitude,
    userAddress.longitude
  );

  const slab = deliverySlabs.find(
    (s) => distance >= s.minDistance && distance < s.maxDistance
  );

  if (!slab) {
    throw new Error(
      `No delivery slab found for a distance of ${distance.toFixed(2)} km. Delivery may not be available in your area.`
    );
  }

  const deliveryFee = slab.price;
  const taxAmount = parseFloat((subTotal * 0.05).toFixed(2));
  const discountAmount = 0;
  const totalAmount = parseFloat(
    (subTotal + taxAmount + deliveryFee - discountAmount).toFixed(2)
  );

  return {
    subTotal,
    taxAmount,
    deliveryFee,
    discountAmount,
    totalAmount,
    distance: parseFloat(distance.toFixed(2)),
    orderItems,
  };
};
