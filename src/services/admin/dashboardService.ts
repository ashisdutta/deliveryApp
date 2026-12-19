import { prisma } from "../../lib/prisma.js";
import {
  getKolkataDaysAgoStart,
  parseKolkataDateRange,
} from "../../lib/dateUtils.js";

/**
 * Aggregates platform statistics for the Super Admin dashboard using DB-level
 * counts, groupings, and Asia/Kolkata date boundaries.
 */
export async function getAdminDashboardStats(
  startDateRaw?: string,
  endDateRaw?: string
) {
  const dateRange = parseKolkataDateRange(startDateRaw, endDateRaw);
  if (dateRange.error) {
    return { error: dateRange.error };
  }

  const createdAtFilter =
    dateRange.start || dateRange.end
      ? {
          createdAt: {
            ...(dateRange.start ? { gte: dateRange.start } : {}),
            ...(dateRange.end ? { lte: dateRange.end } : {}),
          },
        }
      : {};

  const seriesStart = dateRange.start ?? getKolkataDaysAgoStart(30);
  const seriesEnd = dateRange.end ?? new Date();

  const [
    totalRestaurants,
    approvedRestaurants,
    pendingRestaurants,
    rejectedRestaurants,
    suspendedRestaurants,
    openApprovedRestaurants,
    closedApprovedRestaurants,
    totalRestaurantOwners,
    totalCustomers,
    totalMenuItems,
    availableMenuItems,
    moderatedMenuItems,
    recentRestaurants,
    recentAuditLogs,
    registrationsByDateRaw,
    cityDistributionRaw,
  ] = await Promise.all([
    prisma.restaurant.count({ where: createdAtFilter }),
    prisma.restaurant.count({
      where: { ...createdAtFilter, status: "APPROVED" },
    }),
    prisma.restaurant.count({
      where: { ...createdAtFilter, status: "PENDING" },
    }),
    prisma.restaurant.count({
      where: { ...createdAtFilter, status: "REJECTED" },
    }),
    prisma.restaurant.count({
      where: { ...createdAtFilter, status: "SUSPENDED" },
    }),
    prisma.restaurant.count({
      where: { ...createdAtFilter, status: "APPROVED", isOpen: true },
    }),
    prisma.restaurant.count({
      where: { ...createdAtFilter, status: "APPROVED", isOpen: false },
    }),
    prisma.user.count({
      where: { ...createdAtFilter, role: "RESTAURANT_OWNER" },
    }),
    prisma.user.count({
      where: { ...createdAtFilter, role: "CUSTOMER" },
    }),
    prisma.menuItem.count({
      where: { isDeleted: false },
    }),
    prisma.menuItem.count({
      where: {
        isDeleted: false,
        isAvailable: true,
        moderationStatus: "ACTIVE",
      },
    }),
    prisma.menuItem.count({
      where: { isDeleted: false, moderationStatus: "DISABLED" },
    }),
    prisma.restaurant.findMany({
      where: createdAtFilter,
      orderBy: { createdAt: "desc" },
      take: 5,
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
    }),
    prisma.adminAuditLog.findMany({
      orderBy: { createdAt: "desc" },
      take: 10,
    }),
    prisma.$queryRaw<Array<{ date: string; count: number }>>`
      SELECT TO_CHAR(r."createdAt" AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS date,
             COUNT(*)::int AS count
      FROM "Restaurant" r
      WHERE r."createdAt" >= ${seriesStart}
        AND r."createdAt" <= ${seriesEnd}
      GROUP BY 1
      ORDER BY 1 ASC
    `,
    prisma.$queryRaw<Array<{ city: string; count: number }>>`
      SELECT TRIM(a."city") AS city,
             COUNT(*)::int AS count
      FROM "Address" a
      INNER JOIN "Restaurant" r ON r.id = a."restaurantId"
      WHERE a."restaurantId" IS NOT NULL
        AND a."isDeleted" = false
      GROUP BY TRIM(a."city")
      ORDER BY count DESC, city ASC
    `,
  ]);

  return {
    data: {
      restaurants: {
        total: totalRestaurants,
        approved: approvedRestaurants,
        pending: pendingRestaurants,
        rejected: rejectedRestaurants,
        suspended: suspendedRestaurants,
        openApproved: openApprovedRestaurants,
        closedApproved: closedApprovedRestaurants,
      },
      users: {
        totalRestaurantOwners,
        totalCustomers,
      },
      menuItems: {
        total: totalMenuItems,
        available: availableMenuItems,
        moderated: moderatedMenuItems,
      },
      recentRestaurants,
      recentAdministrativeActivities: recentAuditLogs,
      registrationsByDate: registrationsByDateRaw,
      distributionByCity: cityDistributionRaw,
    },
  };
}
