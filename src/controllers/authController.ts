import { type Request, type Response } from "express";
import jwt from "jsonwebtoken";
import { prisma } from "../lib/prisma.js";
import { getJwtSecret } from "../lib/authConfig.js";
import { sendOtpSchema, verifyOtpSchema } from "../types/types.js";

const DEV_OTP = process.env.DEV_OTP || "1234";

/**
 * Strips non-digits and extracts the last 10 digits for canonical phone matching.
 */
export function sanitizePhone(phone: string): string {
  return phone.replace(/\D/g, "").slice(-10);
}

export const sendOtp = async (req: Request, res: Response) => {
  const validation = sendOtpSchema.safeParse(req.body);
  if (!validation.success) {
    return res.status(400).json({ message: "Invalid phone number" });
  }

  const sanitizedPhone = sanitizePhone(validation.data.phone);
  if (sanitizedPhone.length !== 10) {
    return res.status(400).json({ message: "Invalid phone number format. Please provide a 10-digit number." });
  }

  try {
    if (process.env.NODE_ENV === "production") {
      return res.status(503).json({
        message: "OTP provider is not configured for production",
      });
    }
    // TODO: Integrate separate WhatsApp OTP service here
    console.log(`[MOCK WHATSAPP OTP] OTP sent to ${sanitizedPhone}: ${DEV_OTP}`);

    return res.status(200).json({
      message: "OTP sent successfully",
      phone: sanitizedPhone,
    });
  } catch (error) {
    console.error("Send OTP Error:", error);
    return res.status(500).json({ message: "Failed to send OTP" });
  }
};

export const verifyOtp = async (req: Request, res: Response) => {
  const validation = verifyOtpSchema.safeParse(req.body);
  if (!validation.success) {
    return res.status(400).json({
      message: validation.error.issues[0]?.message || "Phone and valid 4-digit OTP are required",
    });
  }

  const { phone, otp } = validation.data;

  try {
    const sanitizedPhone = sanitizePhone(phone);

    if (sanitizedPhone.length !== 10) {
      return res.status(400).json({
        message: "Invalid phone number format. Please provide a 10-digit number.",
      });
    }

    if (process.env.NODE_ENV === "production") {
      return res.status(503).json({
        message: "Mock OTP authentication is disabled in production",
      });
    }

    // Development Mock Check (until WhatsApp OTP service is integrated)
    if (otp !== DEV_OTP) {
      return res.status(401).json({ message: "Invalid or expired OTP" });
    }

    // 1. Fetch user matching their sanitized phone and load active (non-deleted) addresses
    let user = await prisma.user.findUnique({
      where: { phone: sanitizedPhone },
      include: {
        addresses: {
          where: { isDeleted: false },
        },
      },
    });

    let isNewUser = false;

    // 2. Auto-Register if they turn up missing in database rows
    if (!user) {
      user = await prisma.user.create({
        data: {
          phone: sanitizedPhone,
          role: "CUSTOMER",
        },
        include: {
          addresses: {
            where: { isDeleted: false },
          },
        },
      });
      isNewUser = true;
    }

    // 3. Generate secure application access session parameters
    const token = jwt.sign(
      { userId: user.id, role: user.role, tokenVersion: user.tokenVersion ?? 0 },
      getJwtSecret(),
      { expiresIn: "30d" }
    );

    // 4. Verification Check: Profile is complete only if they have assigned a Name
    // AND they have at least 1 active (non-deleted) Address entry
    const hasSavedAddress = user.addresses && user.addresses.length > 0;
    const isProfileComplete = !!(user.name && user.name.trim().length > 0 && hasSavedAddress);

    // 5. Send payload back to Expo application frontend
    return res.status(200).json({
      message: isNewUser ? "Account created successfully" : "Logged in successfully",
      isNewUser,
      user: {
        id: user.id,
        phone: user.phone,
        name: user.name,
        role: user.role,
        isProfileComplete,
      },
      token,
    });
  } catch (error) {
    console.error("Verify OTP Pipeline Crash:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
};

export const logout = async (req: Request, res: Response) => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    const token = authHeader.split(" ")[1];
    if (token) {
      try {
        const decoded = jwt.verify(token, getJwtSecret()) as { userId?: string };
        if (decoded.userId) {
          await prisma.user.update({
            where: { id: decoded.userId },
            data: { tokenVersion: { increment: 1 } },
          });
        }
      } catch {
        // Ignore invalid/expired tokens on logout
      }
    }
  }
  res.json({ message: "Logged out successfully" });
};
