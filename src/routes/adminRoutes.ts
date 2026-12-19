import { Router } from "express";
import { protect, requireSuperAdmin } from "../middlewares/authMiddleware.js";
import { getDashboard } from "../controllers/admin/dashboardController.js";
import {
  getRestaurantById,
  getRestaurantDocuments,
  getRestaurants,
  reviewDocument,
  updateRestaurantApproval,
} from "../controllers/admin/restaurantController.js";
import {
  getRestaurantMenuItems,
  moderateMenuItem,
} from "../controllers/admin/menuController.js";
import {
  getRestaurantOwnerById,
  listRestaurantOwners,
} from "../controllers/admin/userController.js";
import {
  addDeliverySlab,
  deleteDeliverySlab,
  getDeliverySlabs,
  updateDeliverySlab,
} from "../controllers/admin/deliveryPricingController.js";
import { getAuditLogs } from "../controllers/admin/auditController.js";

const router = Router();

// Every /api/admin/* endpoint requires valid JWT + DB-verified SUPER_ADMIN role & unrevoked session
router.use(protect, requireSuperAdmin);

// Dashboard
router.get("/dashboard", getDashboard);

// Restaurant management, onboarding & approval
router.get("/restaurants", getRestaurants);
router.get("/restaurants/:id", getRestaurantById);
router.patch("/restaurants/:id/approval", updateRestaurantApproval);
router.get("/restaurants/:id/documents", getRestaurantDocuments);
router.patch(
  "/restaurants/:id/documents/:documentId/review",
  reviewDocument
);

// Menu inspection & moderation
router.get("/restaurants/:id/menu-items", getRestaurantMenuItems);
router.patch("/menu-items/:id/moderation", moderateMenuItem);

// Read-only restaurant owner directory
router.get("/restaurant-owners", listRestaurantOwners);
router.get("/restaurant-owners/:id", getRestaurantOwnerById);

// Delivery pricing slabs
router.get("/delivery-slabs", getDeliverySlabs);
router.post("/delivery-slabs", addDeliverySlab);
router.put("/delivery-slabs/:id", updateDeliverySlab);
router.delete("/delivery-slabs/:id", deleteDeliverySlab);

// Immutable audit logs
router.get("/audit-logs", getAuditLogs);

export default router;
