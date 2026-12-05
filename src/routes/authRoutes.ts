import { Router } from "express";
import { sendOtp, verifyOtp, logout } from "../controllers/authController.js";
import { sendOtpLimiter, verifyOtpLimiter } from "../middlewares/rateLimiter.js";

const router = Router();

// --- Auth Routes ---
router.post("/sendOtp", sendOtpLimiter, sendOtp);
router.post("/verifyOtp", verifyOtpLimiter, verifyOtp);
router.post("/logout", logout);

export default router;
