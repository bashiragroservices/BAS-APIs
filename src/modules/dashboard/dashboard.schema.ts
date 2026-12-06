import { z } from 'zod';
import { isoDateSchema } from '../../shared/types/common.js';

export const dashboardQuerySchema = z.object({
  range: z.enum(['today', 'week', 'month', 'custom']).default('today'),
  from: isoDateSchema.optional(),
  to: isoDateSchema.optional(),
});

export type DashboardQueryInput = z.infer<typeof dashboardQuerySchema>;
