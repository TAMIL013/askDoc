import type { Request, Response, NextFunction } from "express";
import { getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { findOrCreateUser } from "../repositories/users";

declare global {
  namespace Express {
    interface Request {
      userId: string;
    }
  }
}

function firebaseAuth() {
  if (!getApps().length) {
    const projectId = process.env.FIREBASE_PROJECT_ID;
    if (!projectId) throw new Error("FIREBASE_PROJECT_ID is not set in .env");
    initializeApp({ projectId });
  }
  return getAuth();
}

const unauthenticated = (res: Response) =>
  res.status(401).json({ code: "UNAUTHENTICATED", message: "Please sign in." });

export async function requireUser(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) return unauthenticated(res);

  let decoded;
  try {
    decoded = await firebaseAuth().verifyIdToken(token);
  } catch (err) {
    if (err instanceof Error && err.message.includes("FIREBASE_PROJECT_ID")) throw err;
    return unauthenticated(res);
  }
  if (!decoded.email) return unauthenticated(res);

  req.userId = await findOrCreateUser(decoded.uid, decoded.email, decoded.name ?? decoded.email, decoded.picture ?? null);
  next();
}
