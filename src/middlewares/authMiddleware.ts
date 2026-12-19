import { type Request, type Response, type NextFunction } from "express";
import jwt from "jsonwebtoken";
import { type JwtPayload } from "../types/definitions.js";
import { getJwtSecret } from "../lib/authConfig.js";
import { prisma } from "../lib/prisma.js";

export const protect = (req: Request, res: Response, next: NextFunction) => {
  let token;

  if (
    req.headers.authorization &&
    req.headers.authorization.startsWith("Bearer")
  ) {
    // Extract the token string (format is "Bearer <token>")
    token = req.headers.authorization.split(" ")[1];
  }

  if (!token) {
    res.status(401).json({ message: "Not authorized, no token found" });
    return;
  }

  try {
    // Verify token
    const decoded = jwt.verify(token, getJwtSecret()) as JwtPayload;

    // Attach user info to request object
    req.user = decoded;

    next();
  } catch (error) {
    console.error("JWT Verification Error:", error);
    res.status(401).json({ message: "Not authorized, token failed" });
  }
};

export const restrictTo = (...allowedRoles: string[]) => {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      res.status(403).json({
        message: "Forbidden: You do not have permission to perform this action",
      });
      return;
    }
    next();
  };
};

/**
 * Verifies against the database that the authenticated user still exists,
 * has an unrevoked session (matching tokenVersion), and currently holds SUPER_ADMIN role.
 */
export const requireSuperAdmin = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  if (!req.user) {
    res.status(401).json({ message: "Not authorized, authentication required" });
    return;
  }

  try {
    const dbUser = await prisma.user.findUnique({
      where: { id: req.user.userId },
      select: { id: true, role: true, tokenVersion: true },
    });

    if (!dbUser) {
      res.status(401).json({ message: "Not authorized, account not found" });
      return;
    }

    if (
      req.user.tokenVersion === undefined ||
      req.user.tokenVersion !== dbUser.tokenVersion
    ) {
      res.status(401).json({ message: "Not authorized, session expired or revoked" });
      return;
    }

    if (dbUser.role !== "SUPER_ADMIN") {
      res.status(403).json({
        message: "Forbidden: SUPER_ADMIN access required",
      });
      return;
    }

    req.user.role = dbUser.role;
    next();
  } catch (error) {
    console.error("Admin Auth Verification Error:", error);
    res.status(500).json({ message: "Authentication verification failed" });
  }
};
