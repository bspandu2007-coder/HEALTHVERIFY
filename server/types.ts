export type SourceType = 'pdf' | 'txt' | 'url' | 'text';

export interface SentenceRecord {
  sentenceIndex: number;
  pageNumber: number;
  text: string;
  charStart: number;
  charEnd: number;
}

export interface PageRecord {
  pageNumber: number;
  rawText: string;
  charCount: number;
}

export type IngestionStatus = 'ok' | 'empty' | 'scanned_pdf' | 'corrupted' | 'fetch_error';

export interface IngestedDocument {
  documentId: string;
  documentName: string;
  sourceType: SourceType;
  url?: string;
  status: IngestionStatus;
  errorMessage?: string;
  pageCount: number;
  pages: PageRecord[];
  sentences: SentenceRecord[];
  totalCharacters: number;
}

export type NegationStatus = 'affirmed' | 'negated' | 'conditional';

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

export interface ClaimPairCandidate {
  pairId: string;
  claimA: StructuredClaim;
  claimB: StructuredClaim;
  semanticSimilarity: number;
  topicOverlapScore: number;
  combinedRelevance: number;
  sharedTopicLabel: string;
}

export interface NumericComparisonSignal {
  hasNumericDifference: boolean;
  valuesA: string[];
  valuesB: string[];
  detail: string | null;
}

export interface DateComparisonSignal {
  hasTemporalDifference: boolean;
  yearsA: number[];
  yearsB: number[];
  durationsA: string[];
  durationsB: string[];
  detail: string | null;
}

export interface NegationSignal {
  hasPolarityOpposition: boolean;
  statusA: NegationStatus;
  statusB: NegationStatus;
  detail: string | null;
}

export interface EligibilitySignal {
  hasPopulationDifference: boolean;
  populationA: string | null;
  populationB: string | null;
  detail: string | null;
}

export interface RuleAnalysisSignals {
  numeric: NumericComparisonSignal;
  date: DateComparisonSignal;
  negation: NegationSignal;
  eligibility: EligibilitySignal;
}

export type NliLabel = 'entailment' | 'contradiction' | 'neutral';

export type FindingClassification =
  | 'CONTRADICTION'
  | 'CONTEXT_DIFFERENCE'
  | 'NO_CONTRADICTION'
  | 'INSUFFICIENT_EVIDENCE';

export type FindingSeverity = 'HIGH' | 'MEDIUM' | 'LOW' | 'NONE';

export interface NliPrediction {
  label: NliLabel;
  confidence: number;
  rationale: string;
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

export interface ContextFilterResult {
  differenceExplainedByContext: boolean;
  adjustedClassification: FindingClassification;
  contextFactors: ContextFactor[];
  reasoning: string;
}

export interface EvidenceVerificationResult {
  status: 'VERIFIED' | 'REJECTED';
  exactMatchA: boolean;
  exactMatchB: boolean;
  pageVerifiedA: boolean;
  pageVerifiedB: boolean;
  rejectionReason?: string;
}

export interface SourceReference {
  documentId: string;
  documentName: string;
  sourceType: SourceType;
  pageNumber: number;
  sentenceIndex: number;
  url?: string;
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
  nliPrediction: NliPrediction;
  ruleSignals: RuleAnalysisSignals;
  contextAnalysis: ContextFilterResult;
  evidenceVerification: EvidenceVerificationResult;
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
    status: IngestionStatus;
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

export type FeedbackVerdict =
  | 'agree'
  | 'disagree_false_positive'
  | 'context_explains_difference'
  | 'missed_contradiction'
  | 'evidence_issue';

export interface FeedbackSubmission {
  analysisId: string;
  findingId: string;
  verdict: FeedbackVerdict;
  comment?: string;
  correctedClassification?: FindingClassification;
}

export interface StoredFeedback extends FeedbackSubmission {
  feedbackId: string;
  submittedAt: string;
}
