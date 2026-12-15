import { getGeminiClient, withGeminiRetry } from '../lib/geminiClient.ts';
import type { ClaimPairCandidate, StructuredClaim } from '../types.ts';

const EMBED_CONCURRENCY = 6;
const MIN_COSINE_SIMILARITY = 0.73;
const MIN_COMBINED_RELEVANCE = 0.62;
const MAX_CANDIDATE_PAIRS = 25;

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'of', 'in', 'to', 'for', 'with', 'on', 'by', 'is', 'are',
  'was', 'were', 'be', 'been', 'being', 'at', 'from', 'as', 'that', 'this', 'may', 'can',
  'should', 'must', 'health', 'claim', 'general', 'patients', 'patient', 'use', 'using',
  'daily', 'adults', 'recommended', 'intake', 'routine', 'supplementation',
]);

function tokenize(text: string): Set<string> {
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s/-]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !STOP_WORDS.has(t));
  return new Set(tokens);
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const item of a) {
    if (b.has(item)) intersection++;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function cosineSimilarity(vecA: number[], vecB: number[]): number {
  if (vecA.length === 0 || vecA.length !== vecB.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i++) {
    dot += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

function buildClaimEmbeddingText(claim: StructuredClaim): string {
  return [
    `Topic: ${claim.healthTopic}`,
    `Subject: ${claim.subject}`,
    `Action: ${claim.predicateOrAction}`,
    `Object: ${claim.object}`,
    `Sentence: ${claim.exactSentence}`,
  ].join(' | ');
}

export async function generateClaimEmbeddings(
  claims: StructuredClaim[]
): Promise<Map<string, number[]>> {
  const embeddingsByClaimId = new Map<string, number[]>();
  if (claims.length === 0) return embeddingsByClaimId;

  const ai = getGeminiClient();
  let nextIdx = 0;

  async function worker() {
    while (nextIdx < claims.length) {
      const claim = claims[nextIdx++];
      const result = await withGeminiRetry(`embedClaim(${claim.claimId})`, () =>
        ai.models.embedContent({
          model: 'gemini-embedding-2',
          contents: buildClaimEmbeddingText(claim),
        })
      );
      const vec = result.embeddings?.[0]?.values;
      if (Array.isArray(vec) && vec.length > 0) {
        embeddingsByClaimId.set(claim.claimId, vec);
      }
    }
  }

  const workers = Array.from(
    { length: Math.min(EMBED_CONCURRENCY, claims.length) },
    () => worker()
  );
  await Promise.all(workers);

  return embeddingsByClaimId;
}

export async function matchRelevantClaimPairs(
  claims: StructuredClaim[]
): Promise<ClaimPairCandidate[]> {
  if (claims.length < 2) return [];

  const embeddings = await generateClaimEmbeddings(claims);
  const topicTokenCache = new Map<string, Set<string>>();

  for (const claim of claims) {
    topicTokenCache.set(
      claim.claimId,
      tokenize(`${claim.healthTopic} ${claim.subject} ${claim.object}`)
    );
  }

  const candidates: ClaimPairCandidate[] = [];

  for (let i = 0; i < claims.length; i++) {
    for (let j = i + 1; j < claims.length; j++) {
      const claimA = claims[i];
      const claimB = claims[j];

      // Only compare claims across distinct documents
      if (claimA.documentId === claimB.documentId) continue;

      const vecA = embeddings.get(claimA.claimId);
      const vecB = embeddings.get(claimB.claimId);
      const semanticSimilarity = vecA && vecB ? cosineSimilarity(vecA, vecB) : 0;

      const tokensA = topicTokenCache.get(claimA.claimId)!;
      const tokensB = topicTokenCache.get(claimB.claimId)!;
      const topicOverlapScore = jaccardSimilarity(tokensA, tokensB);

      const sameTopicTokens = [...tokensA].filter((t) => tokensB.has(t));
      const hasTopicLink = sameTopicTokens.length > 0 || semanticSimilarity >= 0.80;

      if (!hasTopicLink || semanticSimilarity < MIN_COSINE_SIMILARITY) {
        continue;
      }

      const combinedRelevance = 0.78 * semanticSimilarity + 0.22 * topicOverlapScore;
      if (combinedRelevance < MIN_COMBINED_RELEVANCE) {
        continue;
      }

      const sharedTopicLabel =
        claimA.healthTopic.toLowerCase() === claimB.healthTopic.toLowerCase()
          ? claimA.healthTopic
          : sameTopicTokens.length > 0
            ? `${claimA.healthTopic} (${sameTopicTokens.slice(0, 3).join(', ')})`
            : claimA.healthTopic;

      candidates.push({
        pairId: `PAIR-${String(candidates.length + 1).padStart(3, '0')}`,
        claimA,
        claimB,
        semanticSimilarity: Number(semanticSimilarity.toFixed(4)),
        topicOverlapScore: Number(topicOverlapScore.toFixed(4)),
        combinedRelevance: Number(combinedRelevance.toFixed(4)),
        sharedTopicLabel,
      });
    }
  }

  candidates.sort((a, b) => b.combinedRelevance - a.combinedRelevance);
  return candidates.slice(0, MAX_CANDIDATE_PAIRS);
}
