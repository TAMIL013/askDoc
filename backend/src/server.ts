import express, { type ErrorRequestHandler } from "express";
import multer from "multer";
import { requireUser } from "./middleware/auth";
import { documentsRouter } from "./routes/documents";
import { chatRouter } from "./routes/chat";
import { failInterruptedDocuments } from "./repositories/documents";

const app = express();
app.use(express.json());

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

app.use("/documents", requireUser, documentsRouter);
app.use("/chat", requireUser, chatRouter);

const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof multer.MulterError) {
    const status = err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
    return res.status(status).json({ code: err.code, message: err.message });
  }
  console.error(err);
  res.status(500).json({ code: "INTERNAL", message: "Something went wrong." });
};
app.use(errorHandler);

const interrupted = await failInterruptedDocuments();
if (interrupted) console.log(`[startup] marked ${interrupted} interrupted document(s) as failed`);

const port = Number(process.env.PORT) || 4000;
app.listen(port, () => {
  console.log(`Backend listening on http://localhost:${port}`);
});
