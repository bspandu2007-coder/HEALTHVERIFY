import { Type, ThinkingLevel } from '@google/genai';
import { getGeminiClient, withGeminiRetry } from '../lib/geminiClient.ts';
import type {
  ClaimPairCandidate,
  FindingClassification,
  NliLabel,
  NliPrediction,
  RuleAnalysisSignals,
} from '../types.ts';

export interface ContradictionAssessment {
  nliPrediction: NliPrediction;
  preliminaryClassification: FindingClassification;
  plainLanguageExplanation: string;
  classificationReason: string;
}

interface RawNliResponse {
  nliLabel: NliLabel;
  confidence: number;
  preliminaryClassification: FindingClassification;
  plainLanguageExplanation: string;
  classificationReason: string;
  rationale: string;
}

export async function detectContradictionForPair(
  pair: ClaimPairCandidate,
  rules: RuleAnalysisSignals
): Promise<ContradictionAssessment> {
  const ai = getGeminiClient();

  const promptPayload = {
    claimA: {
      document: pair.claimA.sourceDocument,
      page: pair.claimA.pageNumber,
      sentence: pair.claimA.exactSentence,
      subject: pair.claimA.subject,
      predicateOrAction: pair.claimA.predicateOrAction,
      object: pair.claimA.object,
      numberOrDosage: pair.claimA.numberOrDosage,
      unit: pair.claimA.unit,
      populationOrAgeGroup: pair.claimA.populationOrAgeGroup,
      timePeriod: pair.claimA.timePeriod,
      conditionsOrExceptions: pair.claimA.conditionsOrExceptions,
      negationStatus: pair.claimA.negationStatus,
    },
    claimB: {
      document: pair.claimB.sourceDocument,
      page: pair.claimB.pageNumber,
      sentence: pair.claimB.exactSentence,
      subject: pair.claimB.subject,
      predicateOrAction: pair.claimB.predicateOrAction,
      object: pair.claimB.object,
      numberOrDosage: pair.claimB.numberOrDosage,
      unit: pair.claimB.unit,
      populationOrAgeGroup: pair.claimB.populationOrAgeGroup,
      timePeriod: pair.claimB.timePeriod,
      conditionsOrExceptions: pair.claimB.conditionsOrExceptions,
      negationStatus: pair.claimB.negationStatus,
    },
    deterministicRuleSignals: rules,
  };

  const response = await withGeminiRetry(`nliCheck(${pair.pairId})`, () =>
    ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: [
        {
          role: 'user',
          parts: [{ text: JSON.stringify(promptPayload, null, 2) }],
        },
      ],
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        systemInstruction:
          'You are a Natural Language Inference (NLI) and health-claim consistency classifier for HealthVerity.\n' +
          'Evaluate whether Claim A and Claim B:\n' +
          '- entail each other (nliLabel="entailment"),\n' +
          '- logically contradict each other when applied to overlapping populations/conditions (nliLabel="contradiction"), or\n' +
          '- are neutral/non-comparable/scoped differently (nliLabel="neutral").\n\n' +
          'Choose preliminaryClassification from:\n' +
          '- "CONTRADICTION": Direct factual, dosage, or recommendation incompatibility on the same topic and overlapping scope.\n' +
          '- "CONTEXT_DIFFERENCE": Claims differ, but conditions, age groups, populations, time periods, or clinical caveats account for the difference.\n' +
          '- "NO_CONTRADICTION": Claims agree, reinforce each other, or address compatible aspects without conflict.\n' +
          '- "INSUFFICIENT_EVIDENCE": Statements are too vague, ambiguous, or disconnected to confirm either agreement or contradiction.\n\n' +
          'RULES:\n' +
          '1. Never give medical advice, diagnoses, or claim either source is medically "true" or "false".\n' +
          '2. confidence (0.0-1.0) reflects textual NLI classification certainty, NOT probability that a medical claim is false.\n' +
          '3. Keep plainLanguageExplanation clear and accessible to non-specialists (1-2 sentences).',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            nliLabel: {
              type: Type.STRING,
              enum: ['entailment', 'contradiction', 'neutral'],
            },
            confidence: { type: Type.NUMBER },
            preliminaryClassification: {
              type: Type.STRING,
              enum: [
                'CONTRADICTION',
                'CONTEXT_DIFFERENCE',
                'NO_CONTRADICTION',
                'INSUFFICIENT_EVIDENCE',
              ],
            },
            rationale: { type: Type.STRING },
            plainLanguageExplanation: { type: Type.STRING },
            classificationReason: { type: Type.STRING },
          },
          required: [
            'nliLabel',
            'confidence',
            'preliminaryClassification',
            'rationale',
            'plainLanguageExplanation',
            'classificationReason',
          ],
        },
      },
    })
  );

  const parsed = JSON.parse((response.text ?? '{}').trim()) as Partial<RawNliResponse>;

  const nliLabel: NliLabel =
    parsed.nliLabel === 'contradiction' || parsed.nliLabel === 'entailment'
      ? parsed.nliLabel
      : 'neutral';

  const preliminaryClassification: FindingClassification =
    parsed.preliminaryClassification === 'CONTRADICTION' ||
    parsed.preliminaryClassification === 'CONTEXT_DIFFERENCE' ||
    parsed.preliminaryClassification === 'NO_CONTRADICTION' ||
    parsed.preliminaryClassification === 'INSUFFICIENT_EVIDENCE'
      ? parsed.preliminaryClassification
      : 'INSUFFICIENT_EVIDENCE';

  const confidence =
    typeof parsed.confidence === 'number' && Number.isFinite(parsed.confidence)
      ? Math.max(0, Math.min(1, Number(parsed.confidence.toFixed(3))))
      : 0.65;

  return {
    nliPrediction: {
      label: nliLabel,
      confidence,
      rationale: parsed.rationale || 'NLI evaluation completed.',
    },
    preliminaryClassification,
    plainLanguageExplanation:
      parsed.plainLanguageExplanation ||
      'These two excerpts discuss related health guidance and were compared for consistency.',
    classificationReason:
      parsed.classificationReason || parsed.rationale || 'Combined NLI and rule-signal classification.',
  };
}
