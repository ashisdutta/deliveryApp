import { z } from "zod";

export const adminRestaurantApprovalSchema = z
  .object({
    status: z.enum(["APPROVED", "REJECTED", "SUSPENDED"]),
    reason: z.string().trim().max(500).optional(),
  })
  .superRefine((data, ctx) => {
    if (
      (data.status === "REJECTED" || data.status === "SUSPENDED") &&
      (!data.reason || data.reason.length === 0)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["reason"],
        message: `A reason is required when setting status to ${data.status}`,
      });
    }
  });

export const adminMenuModerationSchema = z
  .object({
    action: z.enum(["DISABLE", "RESTORE"]),
    reason: z.string().trim().max(500).optional(),
  })
  .superRefine((data, ctx) => {
    if (
      data.action === "DISABLE" &&
      (!data.reason || data.reason.length === 0)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["reason"],
        message: "A reason is required when disabling a menu item",
      });
    }
  });

export const adminDocumentReviewSchema = z
  .object({
    status: z.enum(["APPROVED", "REJECTED"]),
    reason: z.string().trim().max(500).optional(),
  })
  .superRefine((data, ctx) => {
    if (
      data.status === "REJECTED" &&
      (!data.reason || data.reason.length === 0)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["reason"],
        message: "A reason is required when rejecting a document",
      });
    }
  });

export const submitRestaurantDocumentSchema = z.object({
  documentType: z.string().trim().min(1, "Document type is required").max(60),
  documentReference: z
    .string()
    .trim()
    .min(1, "Document reference is required")
    .max(500)
    .refine((val) => !/^https?:\/\//i.test(val), {
      message: "Verification documents must use private storage references, not public URLs",
    }),
});
