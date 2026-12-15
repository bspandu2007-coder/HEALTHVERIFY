const MODULES = [
  {
    index: '01',
    title: 'Document Ingestion',
    detail:
      'Extracts page-by-page text from PDFs using pdfjs-dist, parses UTF-8 TXT files, and fetches public article URLs via cheerio with private-IP/SSRF guards. Splits text deterministically into indexed sentences while preserving exact page numbers and explicitly rejecting empty, encrypted, or scanned image-only PDFs without inventing missing text.',
  },
  {
    index: '02',
    title: 'Structured Claim Extraction',
    detail:
      'Uses Gemini 4 Hydrogen with strict JSON response schemas to extract falsifiable health claims anchored to exact sentence indices: subject, health topic, predicate, object, dosage/unit, population/age group, time period, conditions/exceptions, negation status, and extraction confidence.',
  },
  {
    index: '03',
    title: 'Semantic Matching',
    detail:
      'Computes dense vector embeddings with Gemini Embedding 2 and filters cross-document claim pairs by cosine similarity plus topic/entity token overlap so unrelated claims are never compared.',
  },
  {
    index: '04',
    title: 'Contradiction Detection (NLI + Rules)',
    detail:
      'Combines NLI classification (entailment, contradiction, neutral) with deterministic rules for unit-normalized numeric/dosage ranges, reference years and durations, lexical negation cues, and population eligibility markers.',
  },
  {
    index: '05',
    title: 'Context Filtering',
    detail:
      'Examines candidate conflicts across six clinical context dimensions—age groups, medical conditions, dosages, countries/jurisdictions, time periods, and clinical circumstances—preventing context-explained differences from being mislabeled as contradictions.',
  },
  {
    index: '06',
    title: 'Verbatim Evidence Verification',
    detail:
      'Verifies every quoted claim string, document name, and page number directly against the raw extracted page text before releasing results. Findings that fail exact verification are automatically rejected.',
  },
];

export function ArchitectureView() {
  return (
    <div className="max-w-[1100px] mx-auto px-6 py-8 space-y-8">
      <div className="bg-white border border-slate-200 rounded-lg p-7">
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
          Pipeline Architecture & Guardrails
        </h1>
        <p className="mt-2 text-sm text-slate-600 leading-relaxed max-w-3xl">
          HealthVerity separates factual text comparison from clinical judgment. Every stage
          preserves provenance and applies explicit safeguards against fabricated quotations or
          misleading confidence scores.
        </p>

        <div className="mt-7 grid grid-cols-1 md:grid-cols-2 gap-6 pt-6 border-t border-slate-200">
          {MODULES.map((m) => (
            <div key={m.index} className="space-y-1.5">
              <div className="text-sm font-semibold text-slate-900">
                <span className="font-mono text-blue-700 mr-2">{m.index}.</span>
                {m.title}
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">{m.detail}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg p-7 space-y-4">
        <h2 className="text-lg font-semibold text-slate-900">
          Epistemic & Clinical Safety Standards
        </h2>
        <ul className="space-y-2.5 text-xs text-slate-700 leading-relaxed list-disc pl-5">
          <li>
            <strong>Confidence is not medical truth probability:</strong> Returned confidence scores
            (0.00–1.00) measure model certainty in textual claim classification, never the probability
            that a medical recommendation is true or false.
          </li>
          <li>
            <strong>Model confidence vs. evaluation accuracy:</strong> Automated model confidence is
            explicitly separated from empirical benchmark accuracy, which requires external
            clinical-expert evaluation datasets.
          </li>
          <li>
            <strong>Non-diagnostic scope:</strong> HealthVerity never provides medical diagnosis,
            treatment recommendations, or clinical authority over conflicting guidelines.
          </li>
          <li>
            <strong>Zero fabricated data:</strong> No synthetic analytics, no OCR hallucination on
            scanned PDFs, and automatic rejection of unverified quotes.
          </li>
        </ul>
      </div>
    </div>
  );
}
