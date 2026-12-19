import { type Prisma, type PrismaClient } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { parseKolkataDateRange, parsePagination } from "../../lib/dateUtils.js";

type DbClient = PrismaClient | Prisma.TransactionClient;

export interface AuditLogInput {
  adminId: string;
  action: string;
  resourceType: string;
  resourceId: string;
  previousValue?: Prisma.InputJsonValue | null;
  newValue?: Prisma.InputJsonValue | null;
  reason?: string | null;
}

/**
 * Records an immutable admin audit log entry.
 */
export async function recordAuditLog(
  db: DbClient,
  input: AuditLogInput
) {
  return db.adminAuditLog.create({
    data: {
      adminId: input.adminId,
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId,
      ...(input.previousValue !== undefined && input.previousValue !== null
        ? { previousValue: input.previousValue }
        : {}),
      ...(input.newValue !== undefined && input.newValue !== null
        ? { newValue: input.newValue }
        : {}),
      ...(input.reason ? { reason: input.reason } : {}),
    },
  });
}

export interface AuditLogQuery {
  page?: unknown;
  limit?: unknown;
  adminId?: string;
  action?: string;
  resourceType?: string;
  resourceId?: string;
  startDate?: string;
  endDate?: string;
}

/**
 * Lists admin audit logs with filtering and bounded pagination.
 */
export async function listAuditLogs(query: AuditLogQuery) {
  const { page, limit, skip } = parsePagination(query.page, query.limit, 20, 100);
  const dateRange = parseKolkataDateRange(query.startDate, query.endDate);
  if (dateRange.error) {
    return { error: dateRange.error };
  }

  const where: Prisma.AdminAuditLogWhereInput = {
    ...(query.adminId ? { adminId: query.adminId } : {}),
    ...(query.action ? { action: query.action } : {}),
    ...(query.resourceType ? { resourceType: query.resourceType } : {}),
    ...(query.resourceId ? { resourceId: query.resourceId } : {}),
    ...(dateRange.start || dateRange.end
      ? {
          createdAt: {
            ...(dateRange.start ? { gte: dateRange.start } : {}),
            ...(dateRange.end ? { lte: dateRange.end } : {}),
          },
        }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.adminAuditLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
    }),
    prisma.adminAuditLog.count({ where }),
  ]);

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
