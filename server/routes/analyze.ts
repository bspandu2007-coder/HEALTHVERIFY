import express from 'express';
import multer from 'multer';
import { GeminiServiceError } from '../lib/geminiClient.ts';
import {
  ingestPublicUrl,
  ingestRawTextDocument,
  ingestUploadedFile,
} from '../modules/documentIngestion.ts';
import { runHealthVerityPipeline } from '../modules/pipeline.ts';
import type { IngestedDocument } from '../types.ts';

const MAX_FILES = 6;
const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB per file

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    files: MAX_FILES,
    fileSize: MAX_FILE_BYTES,
  },
  fileFilter: (_req, file, cb) => {
    const name = (file.originalname || '').toLowerCase();
    const allowedMime =
      file.mimetype === 'application/pdf' ||
      file.mimetype === 'text/plain' ||
      file.mimetype === 'application/octet-stream';
    const allowedExt = name.endsWith('.pdf') || name.endsWith('.txt');

    if (allowedMime && (allowedExt || file.mimetype === 'application/pdf' || file.mimetype === 'text/plain')) {
      cb(null, true);
    } else {
      cb(new Error(`Unsupported file type for "${file.originalname}". Only PDF and TXT files are accepted.`));
    }
  },
});

export const analyzeRouter = express.Router();

interface JsonTextDocInput {
  name: string;
  text: string;
}

function parseJsonField<T>(raw: unknown, fallback: T): T {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return fallback;
    return JSON.parse(trimmed) as T;
  }
  if (Array.isArray(raw)) {
    return raw as unknown as T;
  }
  return fallback;
}

analyzeRouter.post(
  '/',
  (req, res, next) => {
    const contentType = req.headers['content-type'] || '';
    if (contentType.includes('multipart/form-data')) {
      upload.array('files', MAX_FILES)(req, res, (err) => {
        if (err) {
          const message = err instanceof Error ? err.message : 'File upload error';
          res.status(400).json({ error: message, code: 'UPLOAD_ERROR' });
          return;
        }
        next();
      });
      return;
    }
    next();
  },
  async (req, res) => {
    try {
      const files = Array.isArray(req.files) ? req.files : [];
      const body = (req.body ?? {}) as Record<string, unknown>;

      let urls: string[] = [];
      let textDocuments: JsonTextDocInput[] = [];

      try {
        const rawUrls = parseJsonField<unknown[]>(body.urls, []);
        if (Array.isArray(rawUrls)) {
          urls = rawUrls.filter((u): u is string => typeof u === 'string' && u.trim().length > 0);
        }

        const rawDocs = parseJsonField<unknown[]>(body.documents ?? body.textDocuments, []);
        if (Array.isArray(rawDocs)) {
          textDocuments = rawDocs.filter(
            (d): d is JsonTextDocInput =>
              typeof d === 'object' &&
              d !== null &&
              typeof (d as JsonTextDocInput).name === 'string' &&
              typeof (d as JsonTextDocInput).text === 'string'
          );
        }
      } catch {
        res.status(400).json({
          error: 'Malformed JSON in "urls" or "documents" field.',
          code: 'INVALID_INPUT_JSON',
        });
        return;
      }

      const totalInputs = files.length + urls.length + textDocuments.length;
      if (totalInputs < 2 || totalInputs > 6) {
        res.status(400).json({
          error: `HealthVerity requires between 2 and 6 documents per analysis (received ${totalInputs}).`,
          code: 'DOCUMENT_COUNT_OUT_OF_RANGE',
        });
        return;
      }

      const ingestionTasks: Array<Promise<IngestedDocument>> = [];
      let runningIndex = 0;

      for (const file of files) {
        const idx = runningIndex++;
        ingestionTasks.push(
          ingestUploadedFile(
            {
              originalname: file.originalname,
              mimetype: file.mimetype,
              buffer: file.buffer,
            },
            idx
          )
        );
      }

      for (const url of urls) {
        const idx = runningIndex++;
        ingestionTasks.push(ingestPublicUrl(url, idx));
      }

      for (const doc of textDocuments) {
        const idx = runningIndex++;
        ingestionTasks.push(ingestRawTextDocument(doc.name, doc.text, idx));
      }

      const ingestedDocuments = await Promise.all(ingestionTasks);
      const validDocs = ingestedDocuments.filter((d) => d.status === 'ok');

      if (validDocs.length < 2) {
        res.status(422).json({
          error:
            'At least 2 readable, non-empty documents are required to compare health claims across sources.',
          code: 'INSUFFICIENT_READABLE_DOCUMENTS',
          documents: ingestedDocuments.map((d) => ({
            documentId: d.documentId,
            documentName: d.documentName,
            sourceType: d.sourceType,
            status: d.status,
            errorMessage: d.errorMessage,
            pageCount: d.pageCount,
          })),
        });
        return;
      }

      const analysis = await runHealthVerityPipeline(ingestedDocuments);
      res.status(200).json(analysis);
    } catch (err) {
      if (err instanceof GeminiServiceError) {
        res.status(err.statusCode).json({
          error: err.message,
          code: err.code,
        });
        return;
      }

      const message = err instanceof Error ? err.message : 'Unexpected server error during analysis.';
      res.status(500).json({
        error: message,
        code: 'ANALYSIS_INTERNAL_ERROR',
      });
    }
  }
);
