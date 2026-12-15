import crypto from 'node:crypto';
import type { AnalysisResponse, IngestedDocument, StructuredClaim, VerifiedFinding } from '../types.ts';
import { extractClaimsFromDocument } from './claimExtractor.ts';
import { runContextFiltering } from './contextFilter.ts';
import { detectContradictionForPair } from './contradictionDetector.ts';
import { verifyFindingEvidence } from './evidenceVerifier.ts';
import { buildVerifiedFinding, formatAnalysisResponse } from './resultFormatter.ts';
import { evaluateDeterministicRules } from './ruleEngine.ts';
import { matchRelevantClaimPairs } from './semanticMatcher.ts';

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < items.length) {
      const current = nextIndex++;
      results[current] = await fn(items[current], current);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

export async function runHealthVerityPipeline(
  documents: IngestedDocument[]
): Promise<AnalysisResponse> {
  const analysisId = `ANL-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const validDocs = documents.filter((d) => d.status === 'ok');

  // Module 2: Structured Claim Extraction across valid documents
  const claimsPerDoc = await mapWithConcurrency(validDocs, 3, (doc, idx) =>
    extractClaimsFromDocument(doc, idx)
  );
  const allClaims: StructuredClaim[] = claimsPerDoc.flat();

  // Module 3: Semantic Matching (only compare claims concerning the same health topic across different docs)
  const matchedPairs = await matchRelevantClaimPairs(allClaims);

  // Modules 4, 5, 6: Contradiction Detection (NLI + Rules) -> Context Filtering -> Evidence Verification
  const evaluated = await mapWithConcurrency(matchedPairs, 4, async (pair, idx) => {
    const rules = evaluateDeterministicRules(pair.claimA, pair.claimB);
    const assessment = await detectContradictionForPair(pair, rules);
    const contextAnalysis = await runContextFiltering(
      pair,
      assessment.preliminaryClassification,
      rules
    );
    const evidenceVerification = verifyFindingEvidence(pair.claimA, pair.claimB, documents);

    return buildVerifiedFinding({
      findingIndex: idx + 1,
      pair,
      assessment,
      rules,
      contextAnalysis,
      evidenceVerification,
      documents,
    });
  });

  // Sort verified findings so CONTRADICTION (HIGH -> LOW) appear first, followed by CONTEXT_DIFFERENCE, etc.
  const classificationRank: Record<string, number> = {
    CONTRADICTION: 0,
    CONTEXT_DIFFERENCE: 1,
    INSUFFICIENT_EVIDENCE: 2,
    NO_CONTRADICTION: 3,
  };
  const severityRank: Record<string, number> = {
    HIGH: 0,
    MEDIUM: 1,
    LOW: 2,
    NONE: 3,
  };

  const verifiedFindings: VerifiedFinding[] = [];
  const rejectedFindings: VerifiedFinding[] = [];

  for (const finding of evaluated) {
    if (finding.evidenceVerification.status === 'VERIFIED') {
      verifiedFindings.push(finding);
    } else {
      rejectedFindings.push(finding);
    }
  }

  verifiedFindings.sort((a, b) => {
    const cDiff = classificationRank[a.classification] - classificationRank[b.classification];
    if (cDiff !== 0) return cDiff;
    const sDiff = severityRank[a.severity] - severityRank[b.severity];
    if (sDiff !== 0) return sDiff;
    return b.confidenceScore - a.confidenceScore;
  });

  return formatAnalysisResponse({
    analysisId,
    documents,
    claims: allClaims,
    matchedPairsEvaluated: matchedPairs.length,
    verifiedFindings,
    rejectedFindings,
  });
}
