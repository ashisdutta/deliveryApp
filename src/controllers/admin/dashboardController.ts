import { type Request, type Response } from "express";
import { getAdminDashboardStats } from "../../services/admin/dashboardService.js";

/**
 * GET /api/admin/dashboard
 */
export const getDashboard = async (req: Request, res: Response) => {
  const startDate =
    typeof req.query.startDate === "string" ? req.query.startDate : undefined;
  const endDate =
    typeof req.query.endDate === "string" ? req.query.endDate : undefined;

  try {
    const result = await getAdminDashboardStats(startDate, endDate);
    if ("error" in result) {
      return res.status(400).json({ success: false, message: result.error });
    }

    return res.status(200).json({
      success: true,
      data: result.data,
    });
  } catch (error) {
    console.error("Admin Dashboard Error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to load dashboard statistics",
    });
  }
};
