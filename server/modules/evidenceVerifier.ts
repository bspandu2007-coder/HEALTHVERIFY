import type { EvidenceVerificationResult, IngestedDocument, StructuredClaim } from '../types.ts';

function normalizeWhitespace(input: string): string {
  return input.replace(/\s+/g, ' ').trim();
}

function verifyClaimAgainstDocument(
  claim: StructuredClaim,
  docMap: Map<string, IngestedDocument>
): { exactMatch: boolean; pageVerified: boolean; reason?: string } {
  const doc = docMap.get(claim.documentId);
  if (!doc) {
    return {
      exactMatch: false,
      pageVerified: false,
      reason: `Referenced document ID "${claim.documentId}" not found in ingested corpus.`,
    };
  }

  if (doc.documentName !== claim.sourceDocument) {
    return {
      exactMatch: false,
      pageVerified: false,
      reason: `Document name mismatch ("${claim.sourceDocument}" vs "${doc.documentName}").`,
    };
  }

  const page = doc.pages.find((p) => p.pageNumber === claim.pageNumber);
  if (!page) {
    return {
      exactMatch: false,
      pageVerified: false,
      reason: `Page ${claim.pageNumber} does not exist in "${doc.documentName}" (${doc.pageCount} pages).`,
    };
  }

  const exactDirect = page.rawText.includes(claim.exactSentence);
  const exactNormalized =
    exactDirect ||
    normalizeWhitespace(page.rawText).includes(normalizeWhitespace(claim.exactSentence));

  if (!exactNormalized) {
    return {
      exactMatch: false,
      pageVerified: true,
      reason: `Quoted sentence on page ${claim.pageNumber} of "${doc.documentName}" could not be matched verbatim against extracted source text.`,
    };
  }

  return {
    exactMatch: true,
    pageVerified: true,
  };
}

export function verifyFindingEvidence(
  claimA: StructuredClaim,
  claimB: StructuredClaim,
  documents: IngestedDocument[]
): EvidenceVerificationResult {
  const docMap = new Map(documents.map((d) => [d.documentId, d]));

  const checkA = verifyClaimAgainstDocument(claimA, docMap);
  const checkB = verifyClaimAgainstDocument(claimB, docMap);

  if (!checkA.exactMatch || !checkA.pageVerified || !checkB.exactMatch || !checkB.pageVerified) {
    const reasons = [checkA.reason, checkB.reason].filter(Boolean).join(' ');
    return {
      status: 'REJECTED',
      exactMatchA: checkA.exactMatch,
      exactMatchB: checkB.exactMatch,
      pageVerifiedA: checkA.pageVerified,
      pageVerifiedB: checkB.pageVerified,
      rejectionReason: reasons || 'Evidence verification failed.',
    };
  }

  return {
    status: 'VERIFIED',
    exactMatchA: true,
    exactMatchB: true,
    pageVerifiedA: true,
    pageVerifiedB: true,
  };
}
