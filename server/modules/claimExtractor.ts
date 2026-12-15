import { Type, ThinkingLevel } from '@google/genai';
import { getGeminiClient, withGeminiRetry } from '../lib/geminiClient.ts';
import type { IngestedDocument, NegationStatus, StructuredClaim } from '../types.ts';

interface RawExtractedClaim {
  sentenceIndex: number;
  exactSentence: string;
  subject: string;
  healthTopic: string;
  predicateOrAction: string;
  object: string;
  numberOrDosage: string | null;
  unit: string | null;
  populationOrAgeGroup: string | null;
  timePeriod: string | null;
  conditionsOrExceptions: string | null;
  negationStatus: NegationStatus;
  confidence: number;
}

const MAX_SENTENCES_PER_BATCH = 60;

function normalizeSpaces(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

export async function extractClaimsFromDocument(
  doc: IngestedDocument,
  docOrderIndex: number
): Promise<StructuredClaim[]> {
  if (doc.status !== 'ok' || doc.sentences.length === 0) {
    return [];
  }

  const ai = getGeminiClient();
  const sentenceByIndex = new Map(doc.sentences.map((s) => [s.sentenceIndex, s]));
  const extractedClaims: StructuredClaim[] = [];
  let claimCounter = 1;

  for (let offset = 0; offset < doc.sentences.length; offset += MAX_SENTENCES_PER_BATCH) {
    const batch = doc.sentences.slice(offset, offset + MAX_SENTENCES_PER_BATCH);
    const formattedSentences = batch
      .map((s) => `[Sentence ${s.sentenceIndex} | Page ${s.pageNumber}] ${s.text}`)
      .join('\n');

    const response = await withGeminiRetry(`claimExtraction(${doc.documentName})`, () =>
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `Document Name: ${doc.documentName}\n\nNumbered Source Sentences:\n${formattedSentences}`,
              },
            ],
          },
        ],
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction:
            'You are a clinical text-extraction engine for HealthVerity. ' +
            'Extract only concrete, falsifiable health, medical, nutritional, regulatory, dosage, eligibility, or guideline claims from the numbered sentences provided. ' +
            'CRITICAL GROUNDING RULES:\n' +
            '1. Every extracted claim MUST reference a valid sentenceIndex from the input.\n' +
            '2. exactSentence MUST be copied verbatim character-for-character from that sentence without paraphrasing, summarizing, or inventing text.\n' +
            '3. Use null (not empty strings or guessed values) when numberOrDosage, unit, populationOrAgeGroup, timePeriod, or conditionsOrExceptions are not explicitly stated in the sentence.\n' +
            '4. negationStatus must be "affirmed", "negated", or "conditional".\n' +
            '5. confidence (0.0 to 1.0) reflects extraction clarity from text only, never medical truth.\n' +
            '6. Skip purely navigational, bibliographic, or non-substantive sentences.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                sentenceIndex: {
                  type: Type.INTEGER,
                  description: 'The exact Sentence number from [Sentence X | Page Y].',
                },
                exactSentence: {
                  type: Type.STRING,
                  description: 'Verbatim copy of the original sentence from the source.',
                },
                subject: {
                  type: Type.STRING,
                  description: 'Primary intervention, substance, condition, or clinical entity.',
                },
                healthTopic: {
                  type: Type.STRING,
                  description: 'Normalized concise health topic (e.g., "Vitamin D supplementation", "Aspirin primary prevention").',
                },
                predicateOrAction: {
                  type: Type.STRING,
                  description: 'Action, recommendation, effect, or contraindication.',
                },
                object: {
                  type: Type.STRING,
                  description: 'Target outcome, dosage, or clinical endpoint.',
                },
                numberOrDosage: {
                  type: Type.STRING,
                  nullable: true,
                  description: 'Explicit numeric value, dose, threshold, or range if stated.',
                },
                unit: {
                  type: Type.STRING,
                  nullable: true,
                  description: 'Explicit measurement unit (e.g., mg, IU, %, mmHg, years) if stated.',
                },
                populationOrAgeGroup: {
                  type: Type.STRING,
                  nullable: true,
                  description: 'Target population, age group, or patient subgroup if stated.',
                },
                timePeriod: {
                  type: Type.STRING,
                  nullable: true,
                  description: 'Explicit date, year, guideline period, or duration if stated.',
                },
                conditionsOrExceptions: {
                  type: Type.STRING,
                  nullable: true,
                  description: 'Explicit clinical conditions, caveats, or exceptions if stated.',
                },
                negationStatus: {
                  type: Type.STRING,
                  enum: ['affirmed', 'negated', 'conditional'],
                  description: 'Whether the claim affirms, negates/advises against, or conditionally qualifies the predicate.',
                },
                confidence: {
                  type: Type.NUMBER,
                  description: 'Extraction certainty from 0.0 to 1.0.',
                },
              },
              required: [
                'sentenceIndex',
                'exactSentence',
                'subject',
                'healthTopic',
                'predicateOrAction',
                'object',
                'negationStatus',
                'confidence',
              ],
            },
          },
        },
      })
    );

    const rawText = (response.text ?? '[]').trim();
    let parsed: RawExtractedClaim[] = [];
    try {
      const json = JSON.parse(rawText);
      if (Array.isArray(json)) {
        parsed = json as RawExtractedClaim[];
      }
    } catch {
      parsed = [];
    }

    for (const item of parsed) {
      let matchedSentence = sentenceByIndex.get(item.sentenceIndex);

      // If index was slightly off, attempt exact verbatim match against batch sentences
      if (!matchedSentence && item.exactSentence) {
        const needle = normalizeSpaces(item.exactSentence);
        matchedSentence = batch.find((s) => normalizeSpaces(s.text) === needle);
      }

      if (!matchedSentence) {
        // Never fabricate sentence provenance
        continue;
      }

      const cleanConfidence =
        typeof item.confidence === 'number' && Number.isFinite(item.confidence)
          ? Math.max(0, Math.min(1, Number(item.confidence.toFixed(3))))
          : 0.75;

      const negStatus: NegationStatus =
        item.negationStatus === 'negated' || item.negationStatus === 'conditional'
          ? item.negationStatus
          : 'affirmed';

      extractedClaims.push({
        claimId: `CLM-D${docOrderIndex + 1}-${String(claimCounter++).padStart(3, '0')}`,
        exactSentence: matchedSentence.text,
        subject: (item.subject || '').trim() || 'Unspecified subject',
        healthTopic: (item.healthTopic || '').trim() || 'General health claim',
        predicateOrAction: (item.predicateOrAction || '').trim() || 'states',
        object: (item.object || '').trim() || '',
        numberOrDosage: item.numberOrDosage ? String(item.numberOrDosage).trim() : null,
        unit: item.unit ? String(item.unit).trim() : null,
        populationOrAgeGroup: item.populationOrAgeGroup ? String(item.populationOrAgeGroup).trim() : null,
        timePeriod: item.timePeriod ? String(item.timePeriod).trim() : null,
        conditionsOrExceptions: item.conditionsOrExceptions ? String(item.conditionsOrExceptions).trim() : null,
        negationStatus: negStatus,
        sourceDocument: doc.documentName,
        documentId: doc.documentId,
        pageNumber: matchedSentence.pageNumber,
        sentenceIndex: matchedSentence.sentenceIndex,
        confidence: cleanConfidence,
      });
    }
  }

  return extractedClaims;
}
