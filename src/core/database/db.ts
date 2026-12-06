import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { getPool } from './client.js';
import * as schema from './schema/index.js';

export type Database = NodePgDatabase<typeof schema>;
export type DbTransaction = Parameters<Parameters<Database['transaction']>[0]>[0];
export type DbExecutor = Database | DbTransaction;

let dbInstance: Database | null = null;

export function getDb(): Database {
  if (dbInstance) return dbInstance;
  dbInstance = drizzle(getPool(), { schema });
  return dbInstance;
}

export async function withTransaction<T>(
  fn: (tx: DbTransaction) => Promise<T>,
  isolationLevel: 'read committed' | 'repeatable read' | 'serializable' = 'read committed',
): Promise<T> {
  return getDb().transaction(fn, { isolationLevel });
}
