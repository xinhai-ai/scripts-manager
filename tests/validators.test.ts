import { describe, expect, it } from 'vitest';
import {
  createCategorySchema,
  createScriptSchema,
  loginSchema,
  reorderCategoriesSchema,
  signRequestSchema,
  updateCategorySchema,
  updateScriptSchema,
  uuidSchema,
} from '@/lib/validators';

const VALID_UUID_1 = '550e8400-e29b-41d4-a716-446655440000';
const VALID_UUID_2 = '660e8400-e29b-41d4-a716-446655440001';

describe('lib/validators', () => {
  describe('uuidSchema & loginSchema', () => {
    it('validates UUIDs properly', () => {
      expect(uuidSchema.safeParse(VALID_UUID_1).success).toBe(true);
      expect(uuidSchema.safeParse('invalid-uuid').success).toBe(false);
    });

    it('validates login payloads and rejects empty or oversized passwords', () => {
      expect(loginSchema.safeParse({ password: 'ValidPassword!123' }).success).toBe(true);
      expect(loginSchema.safeParse({ password: '' }).success).toBe(false);
      expect(loginSchema.safeParse({ password: 'a'.repeat(257) }).success).toBe(false);
    });
  });

  describe('createScriptSchema & updateScriptSchema', () => {
    it('accepts valid script creation payloads and applies defaults', () => {
      const parsed = createScriptSchema.parse({
        name: '  System Check  ',
        description: '  Checks disk and RAM  ',
        content: 'Get-ComputerInfo',
        categoryId: VALID_UUID_1,
      });

      expect(parsed).toEqual({
        name: 'System Check',
        description: 'Checks disk and RAM',
        content: 'Get-ComputerInfo',
        categoryId: VALID_UUID_1,
        requireAdmin: false,
        bypassExecutionPolicy: true,
      });
    });

    it('rejects missing, empty, or oversized script fields and invalid categoryId', () => {
      expect(createScriptSchema.safeParse({ name: '   ', content: 'Write-Host 1' }).success).toBe(false);
      expect(createScriptSchema.safeParse({ name: 'a'.repeat(121), content: 'Write-Host 1' }).success).toBe(false);
      expect(
        createScriptSchema.safeParse({
          name: 'Valid',
          description: 'd'.repeat(501),
          content: 'Write-Host 1',
        }).success
      ).toBe(false);
      expect(
        createScriptSchema.safeParse({
          name: 'Valid',
          content: 'x'.repeat(512 * 1024 + 1),
        }).success
      ).toBe(false);
      expect(
        createScriptSchema.safeParse({
          name: 'Valid',
          content: 'Write-Host 1',
          categoryId: 'not-a-uuid',
        }).success
      ).toBe(false);
    });

    it('requires at least one mutable field in updateScriptSchema', () => {
      expect(updateScriptSchema.safeParse({ id: VALID_UUID_1 }).success).toBe(false);
      expect(updateScriptSchema.safeParse({}).success).toBe(false);
      expect(
        updateScriptSchema.safeParse({
          id: VALID_UUID_1,
          requireAdmin: true,
        }).success
      ).toBe(true);
      expect(
        updateScriptSchema.safeParse({
          categoryId: null,
        }).success
      ).toBe(true);
    });
  });

  describe('createCategorySchema, updateCategorySchema & reorderCategoriesSchema', () => {
    it('validates category creation and rejects empty or oversized names', () => {
      expect(createCategorySchema.parse({ name: '  Networking  ' })).toEqual({ name: 'Networking' });
      expect(createCategorySchema.safeParse({ name: '   ' }).success).toBe(false);
      expect(createCategorySchema.safeParse({ name: 'c'.repeat(81) }).success).toBe(false);
    });

    it('validates category updates and order bounds', () => {
      expect(updateCategorySchema.safeParse({}).success).toBe(false);
      expect(updateCategorySchema.safeParse({ id: VALID_UUID_1 }).success).toBe(false);
      expect(updateCategorySchema.safeParse({ name: 'Tools' }).success).toBe(true);
      expect(updateCategorySchema.safeParse({ order: 5 }).success).toBe(true);
      expect(updateCategorySchema.safeParse({ order: -1 }).success).toBe(false);
      expect(updateCategorySchema.safeParse({ order: 1.5 }).success).toBe(false);
      expect(updateCategorySchema.safeParse({ order: 100_001 }).success).toBe(false);
    });

    it('validates reorderCategoriesSchema arrays', () => {
      expect(
        reorderCategoriesSchema.safeParse({ orderedIds: [VALID_UUID_1, VALID_UUID_2] }).success
      ).toBe(true);
      expect(reorderCategoriesSchema.safeParse({ orderedIds: [] }).success).toBe(false);
      expect(reorderCategoriesSchema.safeParse({ orderedIds: ['not-a-uuid'] }).success).toBe(false);
      expect(
        reorderCategoriesSchema.safeParse({
          orderedIds: Array.from({ length: 501 }, () => VALID_UUID_1),
        }).success
      ).toBe(false);
    });
  });

  describe('signRequestSchema', () => {
    it('accepts valid menu, script, and file signing requests', () => {
      expect(signRequestSchema.safeParse({ target: 'menu' }).success).toBe(true);
      expect(signRequestSchema.safeParse({ target: 'menu', ttlSeconds: 600 }).success).toBe(true);
      expect(
        signRequestSchema.safeParse({ target: 'script', id: VALID_UUID_1, ttlSeconds: 3600 }).success
      ).toBe(true);
      expect(
        signRequestSchema.safeParse({ target: 'file', id: VALID_UUID_2, ttlSeconds: 60 }).success
      ).toBe(true);
    });

    it('rejects missing id for script/file, invalid targets, and out-of-range TTLs', () => {
      expect(signRequestSchema.safeParse({ target: 'script' }).success).toBe(false);
      expect(signRequestSchema.safeParse({ target: 'file' }).success).toBe(false);
      expect(signRequestSchema.safeParse({ target: 'script', id: 'bad-id' }).success).toBe(false);
      expect(signRequestSchema.safeParse({ target: 'unknown' }).success).toBe(false);
      expect(signRequestSchema.safeParse({ target: 'menu', ttlSeconds: 59 }).success).toBe(false);
      expect(
        signRequestSchema.safeParse({ target: 'menu', ttlSeconds: 60 * 60 * 24 * 7 + 1 }).success
      ).toBe(false);
      expect(signRequestSchema.safeParse({ target: 'menu', ttlSeconds: 120.5 }).success).toBe(false);
    });
  });
});
