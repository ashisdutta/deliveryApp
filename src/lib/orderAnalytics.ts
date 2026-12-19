import { Prisma } from "@prisma/client";
import { prisma } from "./prisma.js";

// Orders that count as real: COD, or online orders where money was actually taken.
export const PAID_OR_COD_FILTER = {
  OR: [
    { paymentMethod: "COD" },
    { paymentStatus: { in: ["PAID", "REFUNDED", "REFUND_PENDING"] } },
  ],
};
const PAID_OR_COD_SQL = Prisma.sql`(o."paymentMethod" = 'COD' OR o."paymentStatus" IN ('PAID', 'REFUNDED', 'REFUND_PENDING'))`;

// shortcut: all restaurants are in India (IST, no DST); store a timezone per restaurant if that changes.
const IST_OFFSET_MS = 330 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_RANGE_DAYS = 366;

export type AnalyticsUnit = "hour" | "day" | "month";
export interface DateRange {
  start: Date; // inclusive, UTC instant of IST midnight
  end: Date; // exclusive
  unit: AnalyticsUnit;
}

// Must match the keys produced by bucketKeys() below.
const BUCKET_FORMAT: Record<AnalyticsUnit, string> = {
  hour: "YYYY-MM-DD HH24",
  day: "YYYY-MM-DD",
  month: "YYYY-MM",
};

/** "2026-12-01" -> the UTC instant of 2026-12-01 00:00 IST */
export const istDayStart = (date: string) => new Date(`${date}T00:00:00+05:30`);

/** Today's calendar date in IST, as "YYYY-MM-DD" */
export const istToday = () =>
  new Date(Date.now() + IST_OFFSET_MS).toISOString().slice(0, 10);

const isIstDate = (value: unknown): value is string =>
  typeof value === "string" &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  // Rejects dates that roll over, e.g. 2026-02-31
  new Date(istDayStart(value).getTime() + IST_OFFSET_MS)
    .toISOString()
    .slice(0, 10) === value;

/** Validates ?from=&to= (IST calendar days, inclusive). Returns null if invalid. */
export const parseDateRange = (from: unknown, to: unknown): DateRange | null => {
  if (!isIstDate(from) || !isIstDate(to)) return null;
  const start = istDayStart(from);
  const end = new Date(istDayStart(to).getTime() + DAY_MS);
  const days = Math.round((end.getTime() - start.getTime()) / DAY_MS);
  if (days < 1 || days > MAX_RANGE_DAYS) return null;
  return { start, end, unit: days === 1 ? "hour" : days <= 31 ? "day" : "month" };
};

/** Every bucket key in the range, so empty hours/days show as 0 on the chart. */
export const bucketKeys = ({ start, end, unit }: DateRange): string[] => {
  const keys: string[] = [];
  // Shift by the offset so the UTC getters read IST wall-clock time.
  const cursor = new Date(start.getTime() + IST_OFFSET_MS);
  const last = new Date(end.getTime() + IST_OFFSET_MS);
  while (cursor < last) {
    const iso = cursor.toISOString();
    if (unit === "hour") {
      keys.push(`${iso.slice(0, 10)} ${iso.slice(11, 13)}`);
      cursor.setUTCHours(cursor.getUTCHours() + 1);
    } else if (unit === "day") {
      keys.push(iso.slice(0, 10));
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    } else {
      keys.push(iso.slice(0, 7));
      cursor.setUTCMonth(cursor.getUTCMonth() + 1, 1);
    }
  }
  return keys;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

type StatusGroup = {
  status: string;
  _count: { _all: number };
  _sum: { totalAmount: number | null };
};

/** Totals from a groupBy-by-status result. Cancelled orders count as orders but not as sales. */
const summarize = (groups: StatusGroup[]) => {
  let totalOrders = 0;
  let cancelledOrders = 0;
  let netSales = 0;
  for (const group of groups) {
    totalOrders += group._count._all;
    if (group.status === "CANCELLED") cancelledOrders = group._count._all;
    else netSales += group._sum.totalAmount ?? 0;
  }
  const completedOrders = totalOrders - cancelledOrders;
  return {
    totalOrders,
    cancelledOrders,
    netSales: round2(netSales),
    avgOrderValue: completedOrders > 0 ? round2(netSales / completedOrders) : 0,
  };
};

/**
 * Sales analytics for a date range. Pass restaurantId for one restaurant,
 * omit it for platform-wide numbers (super admin).
 */
export const getOrderAnalytics = async (
  range: DateRange,
  restaurantId?: string
) => {
  const { start, end, unit } = range;
  // createdAt is TIMESTAMP(3) holding UTC; a ::timestamp cast ignores the "Z", so this compares UTC to UTC.
  const rangeSql = Prisma.sql`o."createdAt" >= ${start.toISOString()}::timestamp AND o."createdAt" < ${end.toISOString()}::timestamp`;
  const restaurantSql = restaurantId
    ? Prisma.sql`AND o."restaurantId" = ${restaurantId}`
    : Prisma.empty;

  // Same-length window right before this one, for "vs previous period" deltas.
  const previousStart = new Date(2 * start.getTime() - end.getTime());
  const countByStatus = (from: Date, to: Date) =>
    prisma.order.groupBy({
      by: ["status"],
      where: {
        ...(restaurantId && { restaurantId }),
        createdAt: { gte: from, lt: to },
        ...PAID_OR_COD_FILTER,
      },
      _count: { _all: true },
      _sum: { totalAmount: true },
    });

  const [byStatus, trendRows, topItems, previousByStatus] = await Promise.all([
    countByStatus(start, end),
    prisma.$queryRaw<{ bucket: string; orders: number; sales: number }[]>`
      SELECT to_char(o."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata', ${BUCKET_FORMAT[unit]}) AS bucket,
             COUNT(*)::int AS orders,
             COALESCE(SUM(o."totalAmount") FILTER (WHERE o."status" <> 'CANCELLED'), 0)::float8 AS sales
      FROM "Order" o
      WHERE ${rangeSql} ${restaurantSql} AND ${PAID_OR_COD_SQL}
      GROUP BY 1
      ORDER BY 1
    `,
    prisma.$queryRaw<{ id: string; name: string; qty: number; revenue: number }[]>`
      SELECT m.id, m.name,
             SUM(oi.quantity)::int AS qty,
             SUM(oi.quantity * oi."priceAtBuy")::float8 AS revenue
      FROM "OrderItem" oi
      JOIN "Order" o ON o.id = oi."orderId"
      JOIN "MenuItem" m ON m.id = oi."menuItemId"
      WHERE ${rangeSql} ${restaurantSql} AND ${PAID_OR_COD_SQL}
        AND o."status" <> 'CANCELLED'
      GROUP BY m.id
      ORDER BY qty DESC, revenue DESC
      LIMIT 5
    `,
    countByStatus(previousStart, start),
  ]);

  const statusBreakdown: Record<string, number> = {};
  for (const group of byStatus) statusBreakdown[group.status] = group._count._all;

  const trendByKey = new Map(trendRows.map((row) => [row.bucket, row]));

  return {
    unit,
    summary: summarize(byStatus),
    previousSummary: summarize(previousByStatus),
    trend: bucketKeys(range).map((bucket) => ({
      bucket,
      orders: trendByKey.get(bucket)?.orders ?? 0,
      sales: round2(trendByKey.get(bucket)?.sales ?? 0),
    })),
    topItems: topItems.map((item) => ({ ...item, revenue: round2(item.revenue) })),
    statusBreakdown,
  };
};
