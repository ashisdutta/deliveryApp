import express from "express";
import authRouter from "./authRoutes.js";
import userRouter from "./userRoutes.js";
import resturentRouter from "./restaurantRoutes.js";
import orderRouter from "./orderRoutes.js";
import deliverySlabRouter from "./deliveryPriceSlabRoutes.js";
import customerRouter from "./customerRoutes.js";
import uploadRouter from "./uploadRoutes.js";
import adminRouter from "./adminRoutes.js";

const router = express.Router();

router.get("/health", (_req, res) => {
  res.status(200).json({ status: "ok", timestamp: new Date().toISOString() });
});

router.use("/auth", authRouter);
router.use("/user", userRouter);
router.use("/restaurant", resturentRouter);
router.use("/customer", customerRouter);
router.use("/order", orderRouter);
router.use("/slab", deliverySlabRouter);
router.use("/upload", uploadRouter);
router.use("/admin", adminRouter);

export default router;
