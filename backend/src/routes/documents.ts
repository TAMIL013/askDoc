import { Router, type Request } from "express";
import multer from "multer";
import { createHash } from "node:crypto";
import { PDFDocument } from "pdf-lib";
import {
  findDocumentByHash,
  findDocumentByName,
  nextFreeFilename,
  createDocument,
  listDocuments,
  findDocumentById,
  deleteDocument,
  startNewVersion,
} from "../repositories/documents";
import { processDocument } from "../ingest/process";

const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_PAGES = 100;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_BYTES, files: 1 },
});

export const documentsRouter = Router();

documentsRouter.get("/", async (req, res) => {
  res.json(await listDocuments(req.userId));
});

documentsRouter.post("/", upload.single("file"), async (req, res) => {
  const userId = req.userId;

  const checked = await checkPdf(req);
  if ("error" in checked) return res.status(checked.status).json(checked.error);
  const { file, pageCount, contentHash } = checked;

  const sameContent = await findDocumentByHash(userId, contentHash);
  if (sameContent) {
    return res.status(409).json({
      code: "DUPLICATE_CONTENT",
      message: `You've already uploaded this file as ${sameContent.filename}.`,
      existingFilename: sameContent.filename,
    });
  }

  let filename = cleanFilename(file.originalname);
  const sameName = await findDocumentByName(userId, filename);
  if (sameName) {
    if (req.body.keepBoth !== "true") {
      return res.status(409).json({
        code: "NAME_EXISTS",
        message: `${filename} already exists. Replace it, or keep both?`,
        existingDocumentId: sameName.id,
      });
    }
    filename = await nextFreeFilename(userId, filename);
  }

  const documentId = await createDocument(userId, filename, contentHash);
  if (!documentId) {
    return res.status(409).json({
      code: "CONFLICT",
      message: "The same file or name was just uploaded. Refresh and try again.",
    });
  }

  res.status(202).json({ id: documentId, filename, status: "processing", pageCount });

  void processDocument(documentId, userId, 1, filename, file.buffer);
});

documentsRouter.post("/:id/replace", upload.single("file"), async (req, res) => {
  const userId = req.userId;
  const documentId = req.params.id;
  const existing = UUID.test(documentId) ? await findDocumentById(userId, documentId) : null;
  if (!existing) return res.status(404).json({ code: "NOT_FOUND", message: "This document doesn't exist." });

  const checked = await checkPdf(req);
  if ("error" in checked) return res.status(checked.status).json(checked.error);
  const { file, pageCount, contentHash } = checked;

  if (contentHash === existing.content_hash) {
    return res.status(409).json({
      code: "SAME_VERSION",
      message: "This is the same file as the current version. Nothing to replace.",
    });
  }
  const sameContent = await findDocumentByHash(userId, contentHash);
  if (sameContent) {
    return res.status(409).json({
      code: "DUPLICATE_CONTENT",
      message: `You've already uploaded this file as ${sameContent.filename}.`,
      existingFilename: sameContent.filename,
    });
  }

  const filename = cleanFilename(file.originalname);
  const sameName = await findDocumentByName(userId, filename);
  if (sameName && sameName.id !== documentId) {
    return res.status(409).json({
      code: "NAME_TAKEN",
      message: `You already have another document named ${filename}. Rename the file, or delete that document first.`,
    });
  }

  const version = await startNewVersion(userId, documentId, filename, contentHash);
  if (version === null) {
    return res.status(409).json({
      code: "CONFLICT",
      message: "The same file or name was just uploaded. Refresh and try again.",
    });
  }

  res.status(202).json({ id: documentId, filename, status: "processing", pageCount });
  void processDocument(documentId, userId, version, filename, file.buffer);
});

documentsRouter.delete("/:id", async (req, res) => {
  const deleted = UUID.test(req.params.id) && (await deleteDocument(req.userId, req.params.id));
  if (!deleted) return res.status(404).json({ code: "NOT_FOUND", message: "This document doesn't exist." });
  res.status(204).end();
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type PdfCheck =
  | { file: Express.Multer.File; pageCount: number; contentHash: string }
  | { error: { code: string; message: string }; status: number };

async function checkPdf(req: Request): Promise<PdfCheck> {
  const file = req.file;
  if (!file) return { status: 400, error: { code: "NO_FILE", message: "Send a PDF in the 'file' field." } };

  if (file.buffer.subarray(0, 5).toString("latin1") !== "%PDF-") {
    return {
      status: 415,
      error: { code: "NOT_PDF", message: "Only PDF files are supported for now. In Word, use File → Save as PDF." },
    };
  }

  let pageCount: number;
  try {
    pageCount = (await PDFDocument.load(file.buffer)).getPageCount();
  } catch {
    return { status: 422, error: { code: "UNREADABLE_PDF", message: "This PDF is damaged or password-protected." } };
  }
  if (pageCount > MAX_PAGES) {
    return {
      status: 422,
      error: { code: "TOO_MANY_PAGES", message: `This PDF has ${pageCount} pages. The limit is ${MAX_PAGES}.` },
    };
  }

  const contentHash = createHash("sha256").update(file.buffer).digest("hex");
  return { file, pageCount, contentHash };
}

function cleanFilename(name: string): string {
  const decoded = Buffer.from(name, "latin1").toString("utf8");
  const base = (decoded.split(/[\\/]/).pop() ?? "").trim();
  return (base || "document.pdf").slice(0, 200);
}
