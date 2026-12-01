import postgres from 'postgres';

const connectionString = process.env.POSTGRES_URL || process.env.DATABASE_URL || process.env.POSTGRES_PRISMA_URL;
if (!connectionString) throw new Error('Connect a Postgres database through Vercel Marketplace and set POSTGRES_URL.');

const globalStore = globalThis;
export const sql = globalStore.foodBridgeSql || postgres(connectionString, {
  max: 1,
  idle_timeout: 20,
  connect_timeout: 10,
  prepare: false,
  ssl: 'require',
});
if (process.env.NODE_ENV !== 'production') globalStore.foodBridgeSql = sql;
