// Import the Role enum directly from your generated Prisma client
import { Role } from "@prisma/client";

// Define the exact shape of the payload signed in authController.js
export interface JwtPayload {
  userId: string;
  role: Role;
  tokenVersion?: number;
}

// Extend the Express Request object
declare global {
    namespace Express {
    interface Request {
      user?: JwtPayload;
    }
  }
}
