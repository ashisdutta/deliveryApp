import { type Request, type Response } from "express";
import { listAuditLogs } from "../../services/admin/auditService.js";

/**
 * GET /api/admin/audit-logs
 */
export const getAuditLogs = async (req: Request, res: Response) => {
  try {
    const result = await listAuditLogs({
      page: req.query.page,
      limit: req.query.limit,
      ...(typeof req.query.adminId === "string" && { adminId: req.query.adminId }),
      ...(typeof req.query.action === "string" && { action: req.query.action }),
      ...(typeof req.query.resourceType === "string" && {
        resourceType: req.query.resourceType,
      }),
      ...(typeof req.query.resourceId === "string" && {
        resourceId: req.query.resourceId,
      }),
      ...(typeof req.query.startDate === "string" && {
        startDate: req.query.startDate,
      }),
      ...(typeof req.query.endDate === "string" && {
        endDate: req.query.endDate,
      }),
    });

    if ("error" in result) {
      return res.status(400).json({ success: false, message: result.error });
    }

    return res.status(200).json({
      success: true,
      data: result.items,
      pagination: result.pagination,
    });
  } catch (error) {
    console.error("Admin Audit Logs Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch audit logs",
    });
  }
};
