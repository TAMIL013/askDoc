import { pool } from "../db";

export async function findOrCreateUser(firebaseUid: string, email: string, name: string, picture: string | null) {
  const found = await pool.query<{ id: string }>("SELECT id FROM users WHERE firebase_uid = $1", [firebaseUid]);
  if (found.rows[0]) return found.rows[0].id;

  const created = await pool.query<{ id: string }>(
    `INSERT INTO users (firebase_uid, email, name, picture)
     VALUES ($1, lower($2), $3, $4)
     ON CONFLICT (firebase_uid) DO UPDATE SET email = lower($2)
     RETURNING id`,
    [firebaseUid, email, name, picture],
  );
  return created.rows[0].id;
}
