import { Type, ThinkingLevel } from '@google/genai';
import { getGeminiClient, withGeminiRetry } from '../lib/geminiClient.ts';
import type {
  ClaimPairCandidate,
  ContextFactor,
  ContextFilterResult,
  FindingClassification,
  RuleAnalysisSignals,
} from '../types.ts';

interface RawContextResponse {
  differenceExplainedByContext: boolean;
  adjustedClassification: FindingClassification;
  contextFactors: ContextFactor[];
  reasoning: string;
}

export async function runContextFiltering(
  pair: ClaimPairCandidate,
  preliminaryClassification: FindingClassification,
  rules: RuleAnalysisSignals
): Promise<ContextFilterResult> {
  // Context filtering focuses on pairs flagged as potential CONTRADICTION or CONTEXT_DIFFERENCE
  if (
    preliminaryClassification !== 'CONTRADICTION' &&
    preliminaryClassification !== 'CONTEXT_DIFFERENCE'
  ) {
    return {
      differenceExplainedByContext: false,
      adjustedClassification: preliminaryClassification,
      contextFactors: [],
      reasoning: 'No apparent conflict requiring contextual disambiguation.',
    };
  }

  const ai = getGeminiClient();

  const payload = {
    preliminaryClassification,
    claimA: {
      document: pair.claimA.sourceDocument,
      sentence: pair.claimA.exactSentence,
      populationOrAgeGroup: pair.claimA.populationOrAgeGroup,
      numberOrDosage: pair.claimA.numberOrDosage,
      unit: pair.claimA.unit,
      timePeriod: pair.claimA.timePeriod,
      conditionsOrExceptions: pair.claimA.conditionsOrExceptions,
    },
    claimB: {
      document: pair.claimB.sourceDocument,
      sentence: pair.claimB.exactSentence,
      populationOrAgeGroup: pair.claimB.populationOrAgeGroup,
      numberOrDosage: pair.claimB.numberOrDosage,
      unit: pair.claimB.unit,
      timePeriod: pair.claimB.timePeriod,
      conditionsOrExceptions: pair.claimB.conditionsOrExceptions,
    },
    ruleSignals: rules,
  };

  const response = await withGeminiRetry(`contextFilter(${pair.pairId})`, () =>
    ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: [
        {
          role: 'user',
          parts: [{ text: JSON.stringify(payload, null, 2) }],
        },
      ],
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        systemInstruction:
          'You are the Context Filtering module for HealthVerity.\n' +
          'Your sole job is to determine whether an apparent discrepancy between Claim A and Claim B is genuinely a direct contradiction OR is explained by differing contexts across any of these 6 dimensions:\n' +
          '1. age_group (e.g., adults vs children vs older adults >= 65)\n' +
          '2. medical_condition (e.g., healthy general population vs high-risk/renal/pregnant/diabetic)\n' +
          '3. dosage (e.g., low prophylactic dose vs high therapeutic dose vs toxic upper limit)\n' +
          '4. country_jurisdiction (e.g., US FDA/USPSTF vs UK NICE/NHS vs WHO guidelines)\n' +
          '5. time_period (e.g., older 2016 guideline vs updated 2024 guideline, or acute vs chronic duration)\n' +
          '6. clinical_circumstance (e.g., primary prevention vs secondary prevention, fasting vs post-meal, symptomatic vs asymptomatic)\n\n' +
          'CRITICAL RULE: Do NOT classify two statements as CONTRADICTION when their contexts explain the difference. In that case, set differenceExplainedByContext=true and adjustedClassification="CONTEXT_DIFFERENCE".\n' +
          'Only keep adjustedClassification="CONTRADICTION" when both claims apply to genuinely overlapping populations, contexts, and clinical circumstances yet assert incompatible facts or recommendations.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            differenceExplainedByContext: { type: Type.BOOLEAN },
            adjustedClassification: {
              type: Type.STRING,
              enum: [
                'CONTRADICTION',
                'CONTEXT_DIFFERENCE',
                'NO_CONTRADICTION',
                'INSUFFICIENT_EVIDENCE',
              ],
            },
            contextFactors: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  dimension: {
                    type: Type.STRING,
                    enum: [
                      'age_group',
                      'medical_condition',
                      'dosage',
                      'country_jurisdiction',
                      'time_period',
                      'clinical_circumstance',
                    ],
                  },
                  explainsDifference: { type: Type.BOOLEAN },
                  detail: { type: Type.STRING },
                },
                required: ['dimension', 'explainsDifference', 'detail'],
              },
            },
            reasoning: { type: Type.STRING },
          },
          required: [
            'differenceExplainedByContext',
            'adjustedClassification',
            'contextFactors',
            'reasoning',
          ],
        },
      },
    })
  );

  const parsed = JSON.parse((response.text ?? '{}').trim()) as Partial<RawContextResponse>;
  const contextFactors = Array.isArray(parsed.contextFactors) ? parsed.contextFactors : [];
  const explained = Boolean(parsed.differenceExplainedByContext);

  let adjustedClassification: FindingClassification =
    parsed.adjustedClassification === 'CONTRADICTION' ||
    parsed.adjustedClassification === 'CONTEXT_DIFFERENCE' ||
    parsed.adjustedClassification === 'NO_CONTRADICTION' ||
    parsed.adjustedClassification === 'INSUFFICIENT_EVIDENCE'
      ? parsed.adjustedClassification
      : preliminaryClassification;

  // Enforce invariant: if context explains the difference, never emit CONTRADICTION
  if (explained && adjustedClassification === 'CONTRADICTION') {
    adjustedClassification = 'CONTEXT_DIFFERENCE';
  }

  return {
    differenceExplainedByContext: explained,
    adjustedClassification,
    contextFactors,
    reasoning:
      parsed.reasoning ||
      (explained
        ? 'Context differences account for the apparent discrepancy.'
        : 'No contextual factor resolves the direct incompatibility.'),
  };
}
