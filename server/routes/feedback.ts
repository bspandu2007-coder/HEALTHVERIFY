import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import express from 'express';
import type {
  FeedbackSubmission,
  FeedbackVerdict,
  FindingClassification,
  StoredFeedback,
} from '../types.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const FEEDBACK_FILE = path.resolve(DATA_DIR, 'feedback.json');

// Path confinement guard
if (!FEEDBACK_FILE.startsWith(DATA_DIR + path.sep)) {
  throw new Error('Invalid feedback storage path configuration.');
}

const VALID_VERDICTS: Set<FeedbackVerdict> = new Set([
  'agree',
  'disagree_false_positive',
  'context_explains_difference',
  'missed_contradiction',
  'evidence_issue',
]);

const VALID_CLASSIFICATIONS: Set<FindingClassification> = new Set([
  'CONTRADICTION',
  'CONTEXT_DIFFERENCE',
  'NO_CONTRADICTION',
  'INSUFFICIENT_EVIDENCE',
]);

let writeQueue = Promise.resolve();

async function readAllFeedback(): Promise<StoredFeedback[]> {
  try {
    const raw = await fs.readFile(FEEDBACK_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StoredFeedback[]) : [];
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
      return [];
    }
    throw err;
  }
}

async function appendFeedback(entry: StoredFeedback): Promise<void> {
  writeQueue = writeQueue.then(async () => {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const existing = await readAllFeedback();
    existing.push(entry);
    const tmpFile = path.resolve(DATA_DIR, `feedback.${crypto.randomUUID()}.tmp`);
    await fs.writeFile(tmpFile, JSON.stringify(existing, null, 2), 'utf8');
    await fs.rename(tmpFile, FEEDBACK_FILE);
  });
  await writeQueue;
}

export const feedbackRouter = express.Router();

feedbackRouter.post('/', async (req, res) => {
  try {
    const body = (req.body ?? {}) as Partial<FeedbackSubmission>;

    const analysisId = typeof body.analysisId === 'string' ? body.analysisId.trim() : '';
    const findingId = typeof body.findingId === 'string' ? body.findingId.trim() : '';
    const verdict = body.verdict;
    const comment = typeof body.comment === 'string' ? body.comment.trim().slice(0, 1500) : undefined;
    const correctedClassification = body.correctedClassification;

    if (!analysisId || !/^ANL-[A-Z0-9-]+$/i.test(analysisId)) {
      res.status(400).json({
        error: 'A valid "analysisId" (e.g. "ANL-XXXXXXXX") is required.',
        code: 'INVALID_ANALYSIS_ID',
      });
      return;
    }

    if (!findingId || !/^FND-[A-Z0-9-]+$/i.test(findingId)) {
      res.status(400).json({
        error: 'A valid "findingId" (e.g. "FND-001") is required.',
        code: 'INVALID_FINDING_ID',
      });
      return;
    }

    if (!verdict || !VALID_VERDICTS.has(verdict)) {
      res.status(400).json({
        error:
          'Field "verdict" must be one of: agree, disagree_false_positive, context_explains_difference, missed_contradiction, evidence_issue.',
        code: 'INVALID_VERDICT',
      });
      return;
    }

    if (
      correctedClassification !== undefined &&
      !VALID_CLASSIFICATIONS.has(correctedClassification)
    ) {
      res.status(400).json({
        error:
          'Field "correctedClassification" must be one of: CONTRADICTION, CONTEXT_DIFFERENCE, NO_CONTRADICTION, INSUFFICIENT_EVIDENCE.',
        code: 'INVALID_CLASSIFICATION',
      });
      return;
    }

    const stored: StoredFeedback = {
      feedbackId: `FBK-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      analysisId,
      findingId,
      verdict,
      ...(comment ? { comment } : {}),
      ...(correctedClassification ? { correctedClassification } : {}),
      submittedAt: new Date().toISOString(),
    };

    await appendFeedback(stored);
    res.status(201).json({ status: 'recorded', feedback: stored });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to store feedback.';
    res.status(500).json({ error: message, code: 'FEEDBACK_STORAGE_ERROR' });
  }
});

feedbackRouter.get('/', async (req, res) => {
  try {
    const analysisIdFilter =
      typeof req.query.analysisId === 'string' ? req.query.analysisId.trim() : '';
    const all = await readAllFeedback();
    const filtered = analysisIdFilter
      ? all.filter((f) => f.analysisId === analysisIdFilter)
      : all;

    res.status(200).json({
      count: filtered.length,
      feedback: filtered,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to read feedback.';
    res.status(500).json({ error: message, code: 'FEEDBACK_READ_ERROR' });
  }
});
