import { sql } from 'drizzle-orm';
import type { DbExecutor } from '../../core/database/db.js';
import { documentSequences } from '../../core/database/schema/index.js';

export async function nextDocumentSequence(
  db: DbExecutor,
  prefix: string,
  options?: { padLength?: number; startValue?: number },
): Promise<string> {
  const cleanPrefix = prefix.trim().toUpperCase();
  const padLength = options?.padLength ?? 4;
  const startValue = options?.startValue ?? 1;

  const rows = await db
    .insert(documentSequences)
    .values({
      prefix: cleanPrefix,
      lastValue: startValue,
    })
    .onConflictDoUpdate({
      target: documentSequences.prefix,
      set: {
        lastValue: sql`${documentSequences.lastValue} + 1`,
        updatedAt: new Date(),
      },
    })
    .returning({ lastValue: documentSequences.lastValue });

  const nextVal = rows[0]?.lastValue;
  if (nextVal === undefined) {
    throw new Error(`Failed to allocate document sequence for prefix ${cleanPrefix}`);
  }

  return `${cleanPrefix}-${String(nextVal).padStart(padLength, '0')}`;
}
