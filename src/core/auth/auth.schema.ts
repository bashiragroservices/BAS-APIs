import { z } from 'zod';

export const loginBodySchema = z.object({
  identity: z
    .string()
    .trim()
    .min(3, 'Identity is required.')
    .max(180, 'Identity is too long.'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters.')
    .max(128, 'Password is too long.'),
  rememberMe: z.boolean().optional().default(false),
});

export type LoginInput = z.infer<typeof loginBodySchema>;
