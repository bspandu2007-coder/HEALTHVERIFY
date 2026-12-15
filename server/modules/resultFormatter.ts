import type {
  AnalysisResponse,
  ClaimPairCandidate,
  ContextFilterResult,
  EvidenceVerificationResult,
  FindingClassification,
  FindingSeverity,
  IngestedDocument,
  RuleAnalysisSignals,
  SourceReference,
  StructuredClaim,
  VerifiedFinding,
} from '../types.ts';
import type { ContradictionAssessment } from './contradictionDetector.ts';

export const HEALTHVERITY_DISCLAIMER =
  'HealthVerity compares textual consistency across the supplied documents only. It does not provide medical diagnosis, treatment recommendations, or clinical validation. Model confidence reflects text-classification certainty, not the probability that any medical statement is medically true or false.';

export const METHODOLOGY_NOTE =
  'Confidence scores represent automated NLI and claim-extraction model certainty on textual comparisons (0.00–1.00). They are distinct from empirical accuracy evaluated against an external clinical benchmark.';

function computeSeverity(
  classification: FindingClassification,
  confidence: number,
  rules: RuleAnalysisSignals
): FindingSeverity {
  if (classification === 'NO_CONTRADICTION' || classification === 'INSUFFICIENT_EVIDENCE') {
    return 'NONE';
  }

  if (classification === 'CONTEXT_DIFFERENCE') {
    return rules.numeric.hasNumericDifference || rules.negation.hasPolarityOpposition
      ? 'LOW'
      : 'LOW';
  }

  // CONTRADICTION severity based on explicit clinical/rule conflict signals and model certainty
  if (
    (rules.negation.hasPolarityOpposition || rules.numeric.hasNumericDifference) &&
    confidence >= 0.72
  ) {
    return 'HIGH';
  }

  if (confidence >= 0.6) {
    return 'MEDIUM';
  }

  return 'LOW';
}

function buildSourceRef(claim: StructuredClaim, doc?: IngestedDocument): SourceReference {
  return {
    documentId: claim.documentId,
    documentName: claim.sourceDocument,
    sourceType: doc?.sourceType ?? 'text',
    pageNumber: claim.pageNumber,
    sentenceIndex: claim.sentenceIndex,
    ...(doc?.url ? { url: doc.url } : {}),
  };
}

export function buildVerifiedFinding(params: {
  findingIndex: number;
  pair: ClaimPairCandidate;
  assessment: ContradictionAssessment;
  rules: RuleAnalysisSignals;
  contextAnalysis: ContextFilterResult;
  evidenceVerification: EvidenceVerificationResult;
  documents: IngestedDocument[];
}): VerifiedFinding {
  const {
    findingIndex,
    pair,
    assessment,
    rules,
    contextAnalysis,
    evidenceVerification,
    documents,
  } = params;

  const docById = new Map(documents.map((d) => [d.documentId, d]));
  const finalClassification = contextAnalysis.adjustedClassification;
  const confidenceScore = assessment.nliPrediction.confidence;
  const severity = computeSeverity(finalClassification, confidenceScore, rules);

  const combinedReason =
    contextAnalysis.differenceExplainedByContext &&
    finalClassification === 'CONTEXT_DIFFERENCE'
      ? `${assessment.classificationReason} Context filtering: ${contextAnalysis.reasoning}`
      : assessment.classificationReason;

  const plainExplanation =
    contextAnalysis.differenceExplainedByContext &&
    finalClassification === 'CONTEXT_DIFFERENCE'
      ? `${assessment.plainLanguageExplanation} Context note: ${contextAnalysis.reasoning}`
      : assessment.plainLanguageExplanation;

  return {
    findingId: `FND-${String(findingIndex).padStart(3, '0')}`,
    pairId: pair.pairId,
    healthTopic: pair.sharedTopicLabel,
    statementA: pair.claimA.exactSentence,
    statementB: pair.claimB.exactSentence,
    claimA: pair.claimA,
    claimB: pair.claimB,
    sourceA: buildSourceRef(pair.claimA, docById.get(pair.claimA.documentId)),
    sourceB: buildSourceRef(pair.claimB, docById.get(pair.claimB.documentId)),
    classification: finalClassification,
    severity,
    confidenceScore,
    confidenceInterpretation:
      'Model textual classification confidence (0.00–1.00); not a medical truth probability or benchmark accuracy metric.',
    plainLanguageExplanation: plainExplanation,
    classificationReason: combinedReason,
    semanticSimilarity: pair.semanticSimilarity,
    nliPrediction: assessment.nliPrediction,
    ruleSignals: rules,
    contextAnalysis,
    evidenceVerification,
  };
}

export function formatAnalysisResponse(params: {
  analysisId: string;
  documents: IngestedDocument[];
  claims: StructuredClaim[];
  matchedPairsEvaluated: number;
  verifiedFindings: VerifiedFinding[];
  rejectedFindings: VerifiedFinding[];
}): AnalysisResponse {
  const {
    analysisId,
    documents,
    claims,
    matchedPairsEvaluated,
    verifiedFindings,
    rejectedFindings,
  } = params;

  const claimsByDoc = new Map<string, number>();
  for (const c of claims) {
    claimsByDoc.set(c.documentId, (claimsByDoc.get(c.documentId) ?? 0) + 1);
  }

  const contradictionsCount = verifiedFindings.filter(
    (f) => f.classification === 'CONTRADICTION'
  ).length;
  const contextDifferencesCount = verifiedFindings.filter(
    (f) => f.classification === 'CONTEXT_DIFFERENCE'
  ).length;
  const noContradictionCount = verifiedFindings.filter(
    (f) => f.classification === 'NO_CONTRADICTION'
  ).length;
  const insufficientEvidenceCount = verifiedFindings.filter(
    (f) => f.classification === 'INSUFFICIENT_EVIDENCE'
  ).length;

  return {
    analysisId,
    createdAt: new Date().toISOString(),
    disclaimer: HEALTHVERITY_DISCLAIMER,
    methodologyNote: METHODOLOGY_NOTE,
    documents: documents.map((d) => ({
      documentId: d.documentId,
      documentName: d.documentName,
      sourceType: d.sourceType,
      ...(d.url ? { url: d.url } : {}),
      status: d.status,
      ...(d.errorMessage ? { errorMessage: d.errorMessage } : {}),
      pageCount: d.pageCount,
      sentenceCount: d.sentences.length,
      claimCount: claimsByDoc.get(d.documentId) ?? 0,
    })),
    claims,
    matchedPairsEvaluated,
    findings: verifiedFindings,
    rejectedFindings,
    summary: {
      documentsProcessed: documents.filter((d) => d.status === 'ok').length,
      documentsFailed: documents.filter((d) => d.status !== 'ok').length,
      totalClaimsExtracted: claims.length,
      verifiedFindingsCount: verifiedFindings.length,
      rejectedFindingsCount: rejectedFindings.length,
      contradictionsCount,
      contextDifferencesCount,
      noContradictionCount,
      insufficientEvidenceCount,
    },
  };
}
