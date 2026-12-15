import { z } from 'zod';

export const uuidSchema = z.string().uuid('Invalid UUID format');

export const loginSchema = z.object({
  password: z.string().min(1, 'Password is required').max(256, 'Password is too long'),
});

export const createScriptSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Script name is required')
    .max(120, 'Script name must be at most 120 characters'),
  description: z
    .string()
    .trim()
    .max(500, 'Description must be at most 500 characters')
    .optional()
    .nullable(),
  content: z
    .string()
    .min(1, 'Script content is required')
    .max(512 * 1024, 'Script content must be at most 512 KB'),
  categoryId: uuidSchema.nullable().optional(),
  requireAdmin: z.boolean().optional().default(false),
  bypassExecutionPolicy: z.boolean().optional().default(true),
});

export const updateScriptSchema = z
  .object({
    id: uuidSchema.optional(),
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(500).nullable().optional(),
    content: z.string().min(1).max(512 * 1024).optional(),
    categoryId: uuidSchema.nullable().optional(),
    requireAdmin: z.boolean().optional(),
    bypassExecutionPolicy: z.boolean().optional(),
  })
  .refine(
    (val) =>
      val.name !== undefined ||
      val.description !== undefined ||
      val.content !== undefined ||
      val.categoryId !== undefined ||
      val.requireAdmin !== undefined ||
      val.bypassExecutionPolicy !== undefined,
    { message: 'At least one field must be provided for update' }
  );

export const createCategorySchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Category name is required')
    .max(80, 'Category name must be at most 80 characters'),
});

export const updateCategorySchema = z
  .object({
    id: uuidSchema.optional(),
    name: z.string().trim().min(1).max(80).optional(),
    order: z.number().int().min(0).max(100_000).optional(),
  })
  .refine((val) => val.name !== undefined || val.order !== undefined, {
    message: 'At least one field (name or order) is required',
  });

export const reorderCategoriesSchema = z.object({
  orderedIds: z.array(uuidSchema).min(1).max(500),
});

export const signRequestSchema = z
  .object({
    target: z.enum(['menu', 'script', 'file']),
    id: uuidSchema.optional(),
    ttlSeconds: z.number().int().min(60).max(60 * 60 * 24 * 7).optional(),
  })
  .refine((val) => val.target === 'menu' || Boolean(val.id), {
    message: 'id is required when target is script or file',
    path: ['id'],
  });
