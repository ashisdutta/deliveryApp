import { Router } from "express";
import {
  addRestaurant,
  addItem,
  itemList,
  deleteItem,
  toggleRestaurantStatus,
  updateItem,
  getMyRestaurants,
  getOwnerRestaurantById,
  getPendingRestaurants,
  updateRestaurantApproval,
  resubmitRestaurant,
  submitRestaurantDocument,
} from "../controllers/restaurantController.js";

import { protect, restrictTo } from "../middlewares/authMiddleware.js";

const router = Router();

router.post(
  "/add-restaurant",
  protect,
  restrictTo("RESTAURANT_OWNER", "SUPER_ADMIN"),
  addRestaurant
);
router.post(
  "/add-item",
  protect,
  restrictTo("RESTAURANT_OWNER", "SUPER_ADMIN"),
  addItem
);
router.delete(
  "/delete-item/:id",
  protect,
  restrictTo("RESTAURANT_OWNER", "SUPER_ADMIN"),
  deleteItem
);

router.patch(
  "/:id/toggle-status",
  protect,
  restrictTo("RESTAURANT_OWNER", "SUPER_ADMIN"),
  toggleRestaurantStatus
);

router.patch(
  "/item/:id",
  protect,
  restrictTo("RESTAURANT_OWNER", "SUPER_ADMIN"),
  updateItem
);

router.get(
  "/pending",
  protect,
  restrictTo("SUPER_ADMIN"),
  getPendingRestaurants
);

router.patch(
  "/:id/approval",
  protect,
  restrictTo("SUPER_ADMIN"),
  updateRestaurantApproval
);

router.get(
  "/my-restaurants",
  protect,
  restrictTo("RESTAURANT_OWNER", "SUPER_ADMIN"),
  getMyRestaurants
);

router.get(
  "/owner/:id",
  protect,
  restrictTo("RESTAURANT_OWNER", "SUPER_ADMIN"),
  getOwnerRestaurantById
);

router.patch(
  "/:id/resubmit",
  protect,
  restrictTo("RESTAURANT_OWNER", "SUPER_ADMIN"),
  resubmitRestaurant
);

router.post(
  "/:id/documents",
  protect,
  restrictTo("RESTAURANT_OWNER", "SUPER_ADMIN"),
  submitRestaurantDocument
);

router.get(
  "/:id/items",
  protect,
  restrictTo("RESTAURANT_OWNER", "SUPER_ADMIN"),
  itemList
);

export default router;
