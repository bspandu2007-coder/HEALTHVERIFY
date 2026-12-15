export type SourceType = 'pdf' | 'txt' | 'url' | 'text';
export type NegationStatus = 'affirmed' | 'negated' | 'conditional';
export type FindingClassification =
  | 'CONTRADICTION'
  | 'CONTEXT_DIFFERENCE'
  | 'NO_CONTRADICTION'
  | 'INSUFFICIENT_EVIDENCE';
export type FindingSeverity = 'HIGH' | 'MEDIUM' | 'LOW' | 'NONE';
export type FeedbackVerdict =
  | 'agree'
  | 'disagree_false_positive'
  | 'context_explains_difference'
  | 'missed_contradiction'
  | 'evidence_issue';

export interface StructuredClaim {
  claimId: string;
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
  sourceDocument: string;
  documentId: string;
  pageNumber: number;
  sentenceIndex: number;
  confidence: number;
}

export interface SourceReference {
  documentId: string;
  documentName: string;
  sourceType: SourceType;
  pageNumber: number;
  sentenceIndex: number;
  url?: string;
}

export interface RuleAnalysisSignals {
  numeric: {
    hasNumericDifference: boolean;
    valuesA: string[];
    valuesB: string[];
    detail: string | null;
  };
  date: {
    hasTemporalDifference: boolean;
    yearsA: number[];
    yearsB: number[];
    durationsA: string[];
    durationsB: string[];
    detail: string | null;
  };
  negation: {
    hasPolarityOpposition: boolean;
    statusA: NegationStatus;
    statusB: NegationStatus;
    detail: string | null;
  };
  eligibility: {
    hasPopulationDifference: boolean;
    populationA: string | null;
    populationB: string | null;
    detail: string | null;
  };
}

export interface ContextFactor {
  dimension:
    | 'age_group'
    | 'medical_condition'
    | 'dosage'
    | 'country_jurisdiction'
    | 'time_period'
    | 'clinical_circumstance';
  explainsDifference: boolean;
  detail: string;
}

export interface VerifiedFinding {
  findingId: string;
  pairId: string;
  healthTopic: string;
  statementA: string;
  statementB: string;
  claimA: StructuredClaim;
  claimB: StructuredClaim;
  sourceA: SourceReference;
  sourceB: SourceReference;
  classification: FindingClassification;
  severity: FindingSeverity;
  confidenceScore: number;
  confidenceInterpretation: string;
  plainLanguageExplanation: string;
  classificationReason: string;
  semanticSimilarity: number;
  nliPrediction: {
    label: 'entailment' | 'contradiction' | 'neutral';
    confidence: number;
    rationale: string;
  };
  ruleSignals: RuleAnalysisSignals;
  contextAnalysis: {
    differenceExplainedByContext: boolean;
    adjustedClassification: FindingClassification;
    contextFactors: ContextFactor[];
    reasoning: string;
  };
  evidenceVerification: {
    status: 'VERIFIED' | 'REJECTED';
    exactMatchA: boolean;
    exactMatchB: boolean;
    pageVerifiedA: boolean;
    pageVerifiedB: boolean;
    rejectionReason?: string;
  };
}

export interface AnalysisResponse {
  analysisId: string;
  createdAt: string;
  disclaimer: string;
  methodologyNote: string;
  documents: Array<{
    documentId: string;
    documentName: string;
    sourceType: SourceType;
    url?: string;
    status: 'ok' | 'empty' | 'scanned_pdf' | 'corrupted' | 'fetch_error';
    errorMessage?: string;
    pageCount: number;
    sentenceCount: number;
    claimCount: number;
  }>;
  claims: StructuredClaim[];
  matchedPairsEvaluated: number;
  findings: VerifiedFinding[];
  rejectedFindings: VerifiedFinding[];
  summary: {
    documentsProcessed: number;
    documentsFailed: number;
    totalClaimsExtracted: number;
    verifiedFindingsCount: number;
    rejectedFindingsCount: number;
    contradictionsCount: number;
    contextDifferencesCount: number;
    noContradictionCount: number;
    insufficientEvidenceCount: number;
  };
}

export interface StoredFeedback {
  feedbackId: string;
  analysisId: string;
  findingId: string;
  verdict: FeedbackVerdict;
  comment?: string;
  correctedClassification?: FindingClassification;
  submittedAt: string;
}
