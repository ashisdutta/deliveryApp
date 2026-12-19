import { Router } from "express";
import { restrictTo, protect } from "../middlewares/authMiddleware.js";
import {
  placeOrder,
  markPaymentFailed,
  orderHistory,
  getOrderDetails,
  cancelOrder,
  getRestaurantOrders,
  updateOrderStatus,
  getDashboardStats,
  getRestaurantAnalytics,
  verifyPayment,
  getCustomerOrders,
  calculateOrderPrice,
} from "../controllers/orderController.js";

const router = Router();

router.post("/place-order", protect, placeOrder);
router.post("/verify-payment", protect, verifyPayment);
router.post("/calculate-price", protect, calculateOrderPrice);
router.get("/history", protect, orderHistory);
router.get("/customer-order", protect, getCustomerOrders);

router.get(
  "/restaurant/:restaurantId",
  protect,
  restrictTo("RESTAURANT_OWNER", "SUPER_ADMIN"),
  getRestaurantOrders
);

router.get(
  "/restaurant/:restaurantId/dashboard",
  protect,
  restrictTo("RESTAURANT_OWNER", "SUPER_ADMIN"),
  getDashboardStats
);

router.get(
  "/restaurant/:restaurantId/analytics",
  protect,
  restrictTo("RESTAURANT_OWNER", "SUPER_ADMIN"),
  getRestaurantAnalytics
);

router.post("/:id/payment-failed", protect, markPaymentFailed);
router.patch("/:id/cancel", protect, cancelOrder);

router.patch(
  "/:id/status",
  protect,
  restrictTo("RESTAURANT_OWNER", "SUPER_ADMIN"),
  updateOrderStatus
);

router.get("/:id", protect, getOrderDetails);

export default router;
