import pg from "pg";

export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });

export function isUniqueViolation(err: unknown): boolean {
  return (err as { code?: string })?.code === "23505";
}
