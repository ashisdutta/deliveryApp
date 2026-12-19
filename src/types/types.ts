import { z } from "zod";

// --- Enums ---
const RoleEnum = z.enum(["CUSTOMER", "RESTAURANT_OWNER", "SUPER_ADMIN"]);
import { ItemCategory } from "@prisma/client";

// --- Schemas ---

export const sendOtpSchema = z.object({
  phone: z.string().trim().min(10, "Valid phone number is required"),
});

export const verifyOtpSchema = z.object({
  phone: z.string().trim().min(10, "Valid phone number is required"),
  otp: z.string().trim().length(4, "OTP must be exactly 4 digits"),
});

export const updateUserSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters long").optional(),
});

export const orderSchema = z.object({
  restaurantId: z.uuid({ message: "Invalid Restaurant selection" }),
  addressId: z.uuid(),
  paymentMethod: z.enum(["ONLINE", "COD"]).default("ONLINE"),
  items: z
    .array(
      z.object({
        menuItemId: z.uuid("Invalid Menu Item"),
        quantity: z
          .number()
          .int("Quantity must be a whole number")
          .positive("Quantity must be at least 1"),
        instructions: z.string().trim().max(250).optional(),
      })
    )
    .min(1, "Your cart cannot be empty"),
});

export const addressSchema = z.object({
  street: z.string().min(1, "Street is required"),
  city: z.string().min(1, "City is required"),
  state: z.string().min(1, "State is required"),
  zipCode: z.string().min(1, "Zip code is required"),
  country: z.string().default("India"),
  latitude: z.number().nullish(),
  longitude: z.number().nullish(),
  label: z.string().optional(), // e.g., "Home", "Office"
  isDefault: z.boolean().optional(),
});

export const updateAddressSchema = addressSchema.partial();

export const createRestaurantSchema = z
  .object({
    name: z.string().trim().min(1, "Restaurant name is required"),
    description: z.string().optional(),
    street: z.string().trim().min(1, "Street is required"),
    city: z.string().trim().min(1, "City is required"),
    state: z.string().trim().min(1, "State is required"),
    zipCode: z.string().trim().min(1, "Zip code is required"),
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    imageUrl: z.url("Invalid image URL").optional().or(z.literal("")),
  })
  .refine((data) => !(data.latitude === 0 && data.longitude === 0), {
    message: "Valid restaurant coordinates are required",
  });

export const createCategorySchema = z.object({
  name: z
    .string()
    .min(1, "Category name is required")
    .max(50, "Category name is too long")
    .trim(),
  restaurantId: z.uuid("Invalid Restaurant ID"),
});

export const addItemSchema = z.object({
  name: z.string().min(1, "Item name is required").trim(),
  description: z.string().optional(),
  price: z.number().positive("Price must be a positive number"),
  imageUrl: z.url("Invalid image URL").optional().or(z.literal("")),
  category: z.enum(ItemCategory),
  restaurantId: z.uuid("Invalid Restaurant ID"),
  isAvailable: z.boolean().default(true),
  isVeg: z.boolean().default(true),
});

export const updateItemSchema = z.object({
  name: z.string().trim().min(1, "Item name cannot be empty").optional(),
  description: z.string().optional(),
  price: z.number().positive("Price must be a positive number").optional(),
  imageUrl: z.url("Invalid image URL").optional().or(z.literal("")),
  category: z.enum(ItemCategory).optional(),
  isAvailable: z.boolean().optional(),
  isVeg: z.boolean().optional(),
});

export const restaurantApprovalSchema = z.object({
  status: z.enum(["APPROVED", "REJECTED", "SUSPENDED"]),
});

export const resubmitRestaurantSchema = z
  .object({
    name: z.string().trim().min(1, "Restaurant name is required").optional(),
    description: z.string().optional(),
    street: z.string().trim().min(1, "Street is required").optional(),
    city: z.string().trim().min(1, "City is required").optional(),
    state: z.string().trim().min(1, "State is required").optional(),
    zipCode: z.string().trim().min(1, "Zip code is required").optional(),
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
    imageUrl: z.url("Invalid image URL").optional().or(z.literal("")),
  })
  .refine(
    (data) =>
      !(
        data.latitude !== undefined &&
        data.longitude !== undefined &&
        data.latitude === 0 &&
        data.longitude === 0
      ),
    {
      message: "Valid restaurant coordinates are required",
    }
  );

// --- TypeScript Type Exports ---

export type UpdateUserInput = z.infer<typeof updateUserSchema>;
export type AddressInput = z.infer<typeof addressSchema>;
export type UpdateAddressInput = z.infer<typeof updateAddressSchema>;
