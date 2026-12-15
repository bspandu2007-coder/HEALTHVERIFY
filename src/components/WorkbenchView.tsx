import React, { useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  FileText,
  Globe,
  Link2,
  Loader2,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  AnalysisResponse,
  FeedbackVerdict,
  FindingClassification,
  StoredFeedback,
  VerifiedFinding,
} from '../types';
import { SAMPLE_DOCUMENTS } from '../data/sampleDocuments';

export interface StagedInputItem {
  id: string;
  kind: 'file' | 'url' | 'text';
  name: string;
  file?: File;
  url?: string;
  text?: string;
}

interface WorkbenchViewProps {
  stagedItems: StagedInputItem[];
  setStagedItems: React.Dispatch<React.SetStateAction<StagedInputItem[]>>;
  analysis: AnalysisResponse | null;
  loading: boolean;
  error: string | null;
  onRunAnalysis: () => void;
  onLoadSample: () => void;
}

const CLASSIFICATION_DISPLAY: Record<
  FindingClassification,
  { glyph: string; label: string; textClass: string; surfaceClass: string }
> = {
  CONTRADICTION: {
    glyph: '✖',
    label: 'Contradiction',
    textClass: 'text-rose-700',
    surfaceClass: 'bg-rose-50/70 border-rose-200',
  },
  CONTEXT_DIFFERENCE: {
    glyph: '▲',
    label: 'Context Difference',
    textClass: 'text-amber-700',
    surfaceClass: 'bg-amber-50/60 border-amber-200',
  },
  NO_CONTRADICTION: {
    glyph: '●',
    label: 'No Contradiction',
    textClass: 'text-emerald-700',
    surfaceClass: 'bg-emerald-50/60 border-emerald-200',
  },
  INSUFFICIENT_EVIDENCE: {
    glyph: '○',
    label: 'Insufficient Evidence',
    textClass: 'text-slate-600',
    surfaceClass: 'bg-slate-50 border-slate-200',
  },
};

export function WorkbenchView({
  stagedItems,
  setStagedItems,
  analysis,
  loading,
  error,
  onRunAnalysis,
  onLoadSample,
}: WorkbenchViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [urlDraft, setUrlDraft] = useState('');
  const [textNameDraft, setTextNameDraft] = useState('');
  const [textBodyDraft, setTextBodyDraft] = useState('');
  const [showTextComposer, setShowTextComposer] = useState(false);
  const [activeTab, setActiveTab] = useState<'findings' | 'claims' | 'rejected'>('findings');
  const [classificationFilter, setClassificationFilter] = useState<
    'ALL' | FindingClassification
  >('ALL');
  const [feedbackMap, setFeedbackMap] = useState<Record<string, StoredFeedback>>({});

  const remainingSlots = Math.max(0, 6 - stagedItems.length);

  const handleFilePick = (files: FileList | null) => {
    if (!files) return;
    const additions: StagedInputItem[] = [];
    for (let i = 0; i < files.length && stagedItems.length + additions.length < 6; i++) {
      const f = files[i];
      additions.push({
        id: `file-${Date.now()}-${i}`,
        kind: 'file',
        name: f.name,
        file: f,
      });
    }
    if (additions.length > 0) {
      setStagedItems((prev) => [...prev, ...additions].slice(0, 6));
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleAddUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = urlDraft.trim();
    if (!trimmed || stagedItems.length >= 6) return;
    setStagedItems((prev) => [
      ...prev,
      {
        id: `url-${Date.now()}`,
        kind: 'url',
        name: trimmed,
        url: trimmed,
      },
    ]);
    setUrlDraft('');
  };

  const handleAddTextDoc = (e: React.FormEvent) => {
    e.preventDefault();
    if (!textBodyDraft.trim() || stagedItems.length >= 6) return;
    const title = textNameDraft.trim() || `Excerpt_${stagedItems.length + 1}.txt`;
    setStagedItems((prev) => [
      ...prev,
      {
        id: `text-${Date.now()}`,
        kind: 'text',
        name: title,
        text: textBodyDraft.trim(),
      },
    ]);
    setTextNameDraft('');
    setTextBodyDraft('');
    setShowTextComposer(false);
  };

  const removeItem = (id: string) => {
    setStagedItems((prev) => prev.filter((item) => item.id !== id));
  };

  const filteredFindings = (analysis?.findings ?? []).filter((f) =>
    classificationFilter === 'ALL' ? true : f.classification === classificationFilter
  );

  return (
    <div className="max-w-[1400px] mx-auto px-6 py-8">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Control & Document Ingestion Column */}
        <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-6">
          <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-200">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Document Corpus</h2>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                {stagedItems.length} / 6 sources staged (min 2)
              </p>
            </div>
            <button
              type="button"
              onClick={onLoadSample}
              className="text-xs font-medium text-blue-700 hover:text-blue-800 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Load 3-doc sample
            </button>
          </div>

          {/* Upload PDF / TXT */}
          <div className="mt-5">
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.txt,application/pdf,text/plain"
              multiple
              onChange={(e) => handleFilePick(e.target.files)}
              className="hidden"
            />
            <button
              type="button"
              disabled={remainingSlots === 0 || loading}
              onClick={() => fileInputRef.current?.click()}
              className="w-full flex items-center justify-center gap-2 px-4 py-3 border border-dashed border-slate-300 rounded-md text-sm font-medium text-slate-700 hover:border-blue-600 hover:text-blue-700 hover:bg-slate-50 transition-colors disabled:opacity-50 cursor-pointer"
            >
              <Upload className="w-4 h-4 shrink-0" />
              <span className="whitespace-nowrap">Upload PDF or TXT files</span>
            </button>
          </div>

          {/* Add Public URL */}
          <form onSubmit={handleAddUrl} className="mt-4">
            <label htmlFor="url-input" className="block text-xs font-medium text-slate-600 mb-1.5">
              Add publicly accessible article URL
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Link2 className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="url-input"
                  type="url"
                  value={urlDraft}
                  onChange={(e) => setUrlDraft(e.target.value)}
                  placeholder="https://example.org/guideline"
                  disabled={remainingSlots === 0 || loading}
                  className="w-full pl-8 pr-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>
              <button
                type="submit"
                disabled={!urlDraft.trim() || remainingSlots === 0 || loading}
                className="px-3 py-2 text-xs font-medium bg-slate-100 text-slate-800 border border-slate-200 rounded-md hover:bg-slate-200 disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Add URL
              </button>
            </div>
          </form>

          {/* Toggle Text Composer */}
          <div className="mt-4">
            <button
              type="button"
              disabled={remainingSlots === 0 || loading}
              onClick={() => setShowTextComposer((v) => !v)}
              className="flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 disabled:opacity-40 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{showTextComposer ? 'Hide text snippet editor' : 'Paste plain-text excerpt'}</span>
            </button>

            {showTextComposer && (
              <form onSubmit={handleAddTextDoc} className="mt-3 p-3.5 bg-slate-50 border border-slate-200 rounded-md space-y-2.5">
                <input
                  type="text"
                  value={textNameDraft}
                  onChange={(e) => setTextNameDraft(e.target.value)}
                  placeholder="Document name (e.g. WHO_2024_Note.txt)"
                  className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded focus:outline-none focus:border-blue-600"
                />
                <textarea
                  rows={4}
                  value={textBodyDraft}
                  onChange={(e) => setTextBodyDraft(e.target.value)}
                  placeholder="Paste clinical guideline or health article sentences..."
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded focus:outline-none focus:border-blue-600"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={!textBodyDraft.trim()}
                    className="px-3 py-1.5 text-xs font-medium text-white bg-blue-700 rounded hover:bg-blue-800 disabled:opacity-40 cursor-pointer"
                  >
                    Add Excerpt
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Staged Documents List */}
          <div className="mt-6 pt-4 border-t border-slate-200">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-semibold text-slate-700">Staged Inputs</span>
              {stagedItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => setStagedItems([])}
                  disabled={loading}
                  className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  Clear all
                </button>
              )}
            </div>

            {stagedItems.length === 0 ? (
              <p className="text-xs text-slate-500 leading-relaxed py-3">
                No documents staged yet. Upload 2–6 PDF/TXT files, add public URLs, or load the
                3-document sample corpus.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                {stagedItems.map((item, idx) => (
                  <li key={item.id} className="flex items-start justify-between gap-3 px-3 py-2.5">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-xs font-medium text-slate-900">
                        {item.kind === 'url' ? (
                          <Globe className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        ) : (
                          <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        )}
                        <span className="truncate" title={item.name}>
                          {item.name}
                        </span>
                      </div>
                      <p className="text-[11px] font-mono text-slate-500 mt-0.5 tabular-nums">
                        Source #{idx + 1} · {item.kind.toUpperCase()}
                        {item.file ? ` · ${(item.file.size / 1024).toFixed(1)} KB` : ''}
                        {item.text ? ` · ${item.text.length} chars` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeItem(item.id)}
                      disabled={loading}
                      aria-label={`Remove ${item.name}`}
                      className="p-1 text-slate-400 hover:text-rose-600 shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <button
            type="button"
            disabled={stagedItems.length < 2 || stagedItems.length > 6 || loading}
            onClick={onRunAnalysis}
            className="mt-5 w-full flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 rounded-md hover:bg-blue-800 transition-colors disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap cursor-pointer"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Analyzing Claims...</span>
              </>
            ) : (
              <span>Run Contradiction Check</span>
            )}
          </button>

          {error && (
            <div className="mt-4 p-3 bg-rose-50 border border-rose-200 rounded-md text-xs text-rose-800 leading-relaxed">
              {error}
            </div>
          )}
        </aside>

        {/* Main Analysis Output Viewport */}
        <section className="lg:col-span-8 space-y-6">
          {!analysis && !loading && (
            <div className="bg-white border border-slate-200 rounded-lg p-8">
              <h1 className="text-2xl font-bold text-slate-900 tracking-tight text-balance">
                Verify Textual Consistency Across Health Documents
              </h1>
              <p className="mt-3 text-sm text-slate-600 leading-relaxed max-w-2xl">
                HealthVerity ingests 2 to 6 PDFs, text files, or public health articles, extracts
                verbatim claims with page and sentence provenance, matches claims on the same topic
                via vector embeddings, applies deterministic numeric/date/negation/eligibility rules
                alongside NLI classification, filters out differences explained by clinical context,
                and rejects any finding without exact source verification.
              </p>

              <div className="mt-6 pt-6 border-t border-slate-200 grid grid-cols-1 md:grid-cols-3 gap-6">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">01. Verbatim Provenance</h3>
                  <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                    Every statement is tied to its source filename, page number, and sentence index.
                    Scanned or empty documents are flagged without inventing text.
                  </p>
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">02. Context Filtering</h3>
                  <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                    Discrepancies across age groups, medical conditions, dosages, jurisdictions, or
                    time periods are classified as context differences rather than false conflicts.
                  </p>
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">03. Strict Verification</h3>
                  <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                    Module 6 checks every quoted claim character-for-character against extracted page
                    text and rejects unverified findings before results are returned.
                  </p>
                </div>
              </div>

              <div className="mt-7 flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={onLoadSample}
                  className="px-4 py-2 text-sm font-semibold text-white bg-blue-700 rounded-md hover:bg-blue-800 transition-colors cursor-pointer"
                >
                  Load Sample Corpus ({SAMPLE_DOCUMENTS.length} documents)
                </button>
                <span className="text-xs text-slate-500">
                  Tests dosage conflict, age-group context filtering, and pediatric contraindication rules.
                </span>
              </div>
            </div>
          )}

          {loading && (
            <div className="bg-white border border-slate-200 rounded-lg p-8 space-y-4">
              <div className="flex items-center gap-3">
                <Loader2 className="w-5 h-5 text-blue-700 animate-spin" />
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Running 7-Stage Contradiction Pipeline
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Ingesting documents · Extracting structured claims · Computing embeddings · Running
                    NLI, deterministic rules & context filter · Verifying verbatim evidence
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-4 gap-4 pt-2">
                {[1, 2, 3, 4].map((n) => (
                  <div key={n} className="h-16 bg-slate-100 rounded animate-pulse" />
                ))}
              </div>
            </div>
          )}

          {analysis && !loading && (
            <>
              {/* Clinical Safety & Interpretation Notice */}
              <div className="bg-white border border-slate-200 rounded-lg px-5 py-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 font-mono tabular-nums mb-1.5">
                  <span>Analysis ID: {analysis.analysisId}</span>
                  <span>{new Date(analysis.createdAt).toLocaleString()}</span>
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">{analysis.disclaimer}</p>
              </div>

              {/* Real Telemetry Summary Strip (Zero Fake Analytics) */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <div className="text-xs text-slate-500">Documents Ingested</div>
                  <div className="mt-1 text-2xl font-mono font-semibold text-slate-900 tabular-nums">
                    {analysis.summary.documentsProcessed}
                    <span className="text-xs font-normal text-slate-400 ml-1">
                      / {analysis.documents.length}
                    </span>
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <div className="text-xs text-slate-500">Claims Extracted</div>
                  <div className="mt-1 text-2xl font-mono font-semibold text-slate-900 tabular-nums">
                    {analysis.summary.totalClaimsExtracted}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <div className="text-xs text-slate-500">Contradictions</div>
                  <div className="mt-1 text-2xl font-mono font-semibold text-rose-700 tabular-nums">
                    {analysis.summary.contradictionsCount}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <div className="text-xs text-slate-500">Context Differences</div>
                  <div className="mt-1 text-2xl font-mono font-semibold text-amber-700 tabular-nums">
                    {analysis.summary.contextDifferencesCount}
                  </div>
                </div>
              </div>

              {/* Document Ingestion Status Table */}
              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-900">Ingested Source Manifest</h3>
                  <span className="text-xs font-mono text-slate-500 tabular-nums">
                    {analysis.matchedPairsEvaluated} topic-matched pairs evaluated
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="py-2.5 px-4 font-semibold">Document</th>
                        <th className="py-2.5 px-4 font-semibold">Type</th>
                        <th className="py-2.5 px-4 font-semibold">Status</th>
                        <th className="py-2.5 px-4 font-semibold text-right">Pages</th>
                        <th className="py-2.5 px-4 font-semibold text-right">Sentences</th>
                        <th className="py-2.5 px-4 font-semibold text-right">Claims</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {analysis.documents.map((doc) => (
                        <tr key={doc.documentId} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-4 font-medium text-slate-900 max-w-xs truncate">
                            {doc.documentName}
                            {doc.errorMessage && (
                              <div className="text-[11px] text-rose-700 font-normal mt-0.5 whitespace-normal">
                                {doc.errorMessage}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-4 font-mono uppercase text-slate-500">
                            {doc.sourceType}
                          </td>
                          <td className="py-2.5 px-4 font-mono">
                            {doc.status === 'ok' ? (
                              <span className="text-emerald-700">● Readable</span>
                            ) : (
                              <span className="text-rose-700">✖ {doc.status}</span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                            {doc.pageCount}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                            {doc.sentenceCount}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-900 font-medium">
                            {doc.claimCount}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* View Switcher & Filters */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-md">
                  <button
                    type="button"
                    onClick={() => setActiveTab('findings')}
                    className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                      activeTab === 'findings'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Verified Findings ({analysis.findings.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('claims')}
                    className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                      activeTab === 'claims'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Extracted Claims ({analysis.claims.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('rejected')}
                    className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                      activeTab === 'rejected'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Rejected Evidence ({analysis.rejectedFindings.length})
                  </button>
                </div>

                {activeTab === 'findings' && (
                  <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-md">
                    {(['ALL', 'CONTRADICTION', 'CONTEXT_DIFFERENCE', 'NO_CONTRADICTION'] as const).map(
                      (key) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setClassificationFilter(key)}
                          className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                            classificationFilter === key
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {key === 'ALL' ? 'All' : CLASSIFICATION_DISPLAY[key].label}
                        </button>
                      )
                    )}
                  </div>
                )}
              </div>

              {/* Active Tab Content */}
              {activeTab === 'findings' && (
                <div className="space-y-5">
                  {filteredFindings.length === 0 ? (
                    <div className="bg-white border border-slate-200 rounded-lg p-6 text-sm text-slate-600">
                      No verified findings match the selected filter.
                    </div>
                  ) : (
                    filteredFindings.map((finding) => (
                      <FindingCard
                        key={finding.findingId}
                        analysisId={analysis.analysisId}
                        finding={finding}
                        submittedFeedback={feedbackMap[finding.findingId]}
                        onFeedbackSaved={(fb) =>
                          setFeedbackMap((prev) => ({ ...prev, [finding.findingId]: fb }))
                        }
                      />
                    ))
                  )}
                </div>
              )}

              {activeTab === 'claims' && (
                <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                        <tr>
                          <th className="py-2.5 px-3 font-semibold">ID</th>
                          <th className="py-2.5 px-3 font-semibold">Topic & Structure</th>
                          <th className="py-2.5 px-3 font-semibold">Exact Verbatim Sentence</th>
                          <th className="py-2.5 px-3 font-semibold">Source & Loc</th>
                          <th className="py-2.5 px-3 font-semibold text-right">Conf.</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {analysis.claims.map((c) => (
                          <tr key={c.claimId} className="align-top hover:bg-slate-50/70">
                            <td className="py-3 px-3 font-mono text-slate-700 whitespace-nowrap">
                              {c.claimId}
                            </td>
                            <td className="py-3 px-3 min-w-[200px] space-y-1">
                              <div className="font-semibold text-slate-900">{c.healthTopic}</div>
                              <div className="text-slate-600">
                                {c.subject} → {c.predicateOrAction} → {c.object}
                              </div>
                              <div className="text-[11px] font-mono text-slate-500">
                                {c.negationStatus}
                                {c.numberOrDosage ? ` · ${c.numberOrDosage}${c.unit ? ' ' + c.unit : ''}` : ''}
                                {c.populationOrAgeGroup ? ` · ${c.populationOrAgeGroup}` : ''}
                                {c.timePeriod ? ` · ${c.timePeriod}` : ''}
                              </div>
                            </td>
                            <td className="py-3 px-3 text-slate-800 leading-relaxed max-w-md">
                              “{c.exactSentence}”
                              {c.conditionsOrExceptions && (
                                <div className="text-[11px] text-slate-500 mt-1">
                                  Condition: {c.conditionsOrExceptions}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-3 font-mono text-slate-600 whitespace-nowrap">
                              <div className="truncate max-w-[160px]" title={c.sourceDocument}>
                                {c.sourceDocument}
                              </div>
                              <div className="text-[11px] text-slate-400 tabular-nums">
                                p.{c.pageNumber} · s.{c.sentenceIndex}
                              </div>
                            </td>
                            <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-800">
                              {c.confidence.toFixed(2)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {activeTab === 'rejected' && (
                <div className="bg-white border border-slate-200 rounded-lg p-6">
                  {analysis.rejectedFindings.length === 0 ? (
                    <p className="text-sm text-slate-600">
                      All evaluated pairs passed Module 6 verbatim evidence verification. Zero findings
                      were rejected.
                    </p>
                  ) : (
                    <div className="space-y-4">
                      {analysis.rejectedFindings.map((rf) => (
                        <div
                          key={rf.findingId}
                          className="p-4 border border-rose-200 bg-rose-50/40 rounded-md text-xs space-y-2"
                        >
                          <div className="font-mono font-semibold text-rose-800">
                            {rf.findingId} · REJECTED BY EVIDENCE VERIFIER
                          </div>
                          <div className="text-rose-700">{rf.evidenceVerification.rejectionReason}</div>
                          <div className="text-slate-600">
                            A: “{rf.statementA}” · B: “{rf.statementB}”
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}

function FindingCard({
  analysisId,
  finding,
  submittedFeedback,
  onFeedbackSaved,
}: {
  analysisId: string;
  finding: VerifiedFinding;
  submittedFeedback?: StoredFeedback;
  onFeedbackSaved: (fb: StoredFeedback) => void;
}) {
  const [showDetails, setShowDetails] = useState(false);
  const [showFeedback, setShowFeedback] = useState(false);
  const [verdict, setVerdict] = useState<FeedbackVerdict>('agree');
  const [comment, setComment] = useState('');
  const [submittingFb, setSubmittingFb] = useState(false);
  const [fbError, setFbError] = useState<string | null>(null);

  const meta = CLASSIFICATION_DISPLAY[finding.classification];

  const handleFeedbackSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingFb(true);
    setFbError(null);
    try {
      const res = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          analysisId,
          findingId: finding.findingId,
          verdict,
          comment: comment.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to record feedback.');
      }
      onFeedbackSaved(data.feedback);
      setShowFeedback(false);
      setComment('');
    } catch (err) {
      setFbError(err instanceof Error ? err.message : 'Unable to submit feedback.');
    } finally {
      setSubmittingFb(false);
    }
  };

  return (
    <article className="bg-white border border-slate-200 rounded-lg overflow-hidden">
      {/* Header Row */}
      <div className={`px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 ${meta.surfaceClass}`}>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className={`font-semibold ${meta.textClass}`}>
            {meta.glyph} {meta.label}
          </span>
          <span className="text-slate-300" aria-hidden="true">·</span>
          <span className="font-mono text-slate-700">Severity: {finding.severity}</span>
          <span className="text-slate-300" aria-hidden="true">·</span>
          <span className="text-slate-600">{finding.healthTopic}</span>
        </div>

        <div className="flex items-center gap-3 text-xs font-mono text-slate-600 tabular-nums">
          <span>Model Conf: {finding.confidenceScore.toFixed(2)}</span>
          <span className="text-slate-300" aria-hidden="true">·</span>
          <span>Sim: {finding.semanticSimilarity.toFixed(2)}</span>
          <span className="text-slate-300" aria-hidden="true">·</span>
          <span className="text-emerald-700">✓ Evidence Verified</span>
        </div>
      </div>

      {/* Side-by-Side Verbatim Evidence Quotations */}
      <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-200">
        <div className="p-5">
          <div className="flex items-center justify-between text-xs text-slate-500 font-mono mb-2">
            <span className="truncate font-medium text-slate-800" title={finding.sourceA.documentName}>
              {finding.sourceA.documentName}
            </span>
            <span className="whitespace-nowrap ml-2 tabular-nums">
              Page {finding.sourceA.pageNumber} · Sent. {finding.sourceA.sentenceIndex}
            </span>
          </div>
          <blockquote className="text-sm text-slate-900 leading-relaxed">
            “{finding.statementA}”
          </blockquote>
        </div>

        <div className="p-5">
          <div className="flex items-center justify-between text-xs text-slate-500 font-mono mb-2">
            <span className="truncate font-medium text-slate-800" title={finding.sourceB.documentName}>
              {finding.sourceB.documentName}
            </span>
            <span className="whitespace-nowrap ml-2 tabular-nums">
              Page {finding.sourceB.pageNumber} · Sent. {finding.sourceB.sentenceIndex}
            </span>
          </div>
          <blockquote className="text-sm text-slate-900 leading-relaxed">
            “{finding.statementB}”
          </blockquote>
        </div>
      </div>

      {/* Plain Language Explanation & Reasoning */}
      <div className="px-5 py-4 border-t border-slate-200 bg-slate-50/50 space-y-2.5">
        <p className="text-sm text-slate-800 leading-relaxed">{finding.plainLanguageExplanation}</p>
        <p className="text-xs text-slate-600 leading-relaxed">
          <span className="font-semibold text-slate-700">Classification basis: </span>
          {finding.classificationReason}
        </p>

        {/* Action Bar */}
        <div className="pt-2 flex flex-wrap items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => setShowDetails((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900 cursor-pointer"
          >
            {showDetails ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            <span>{showDetails ? 'Hide NLI, rule & context trace' : 'Inspect NLI, rule & context trace'}</span>
          </button>

          {submittedFeedback ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-mono text-emerald-700">
              <Check className="w-3.5 h-3.5" />
              Feedback recorded ({submittedFeedback.feedbackId}: {submittedFeedback.verdict})
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setShowFeedback((v) => !v)}
              className="text-xs font-medium text-blue-700 hover:text-blue-800 hover:underline cursor-pointer"
            >
              {showFeedback ? 'Cancel feedback' : 'Submit review feedback'}
            </button>
          )}
        </div>

        {/* Technical Trace Drawer */}
        {showDetails && (
          <div className="mt-3 pt-3 border-t border-slate-200 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-slate-600">
            <div className="space-y-1.5">
              <div className="font-semibold text-slate-800">NLI & Deterministic Rules</div>
              <div className="font-mono text-[11px]">
                NLI: {finding.nliPrediction.label} ({finding.nliPrediction.confidence.toFixed(2)})
              </div>
              {finding.ruleSignals.numeric.detail && (
                <div>Numeric: {finding.ruleSignals.numeric.detail}</div>
              )}
              {finding.ruleSignals.negation.detail && (
                <div>Negation: {finding.ruleSignals.negation.detail}</div>
              )}
              {finding.ruleSignals.date.detail && (
                <div>Temporal: {finding.ruleSignals.date.detail}</div>
              )}
              {finding.ruleSignals.eligibility.detail && (
                <div>Eligibility: {finding.ruleSignals.eligibility.detail}</div>
              )}
              <div className="text-[11px] text-slate-500 pt-1">
                {finding.confidenceInterpretation}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="font-semibold text-slate-800">Context Filtering (Module 5)</div>
              <div>{finding.contextAnalysis.reasoning}</div>
              {finding.contextAnalysis.contextFactors.length > 0 && (
                <ul className="space-y-1 pt-1">
                  {finding.contextAnalysis.contextFactors.map((cf, i) => (
                    <li key={i} className="text-[11px]">
                      <span className="font-mono text-slate-800">{cf.dimension}</span>:{' '}
                      {cf.detail}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}

        {/* Inline Feedback Form */}
        {showFeedback && !submittedFeedback && (
          <form
            onSubmit={handleFeedbackSubmit}
            className="mt-3 pt-3 border-t border-slate-200 space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Assessment Verdict
                </label>
                <select
                  value={verdict}
                  onChange={(e) => setVerdict(e.target.value as FeedbackVerdict)}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded focus:outline-none focus:border-blue-600"
                >
                  <option value="agree">Agree with classification</option>
                  <option value="disagree_false_positive">Disagree — false positive</option>
                  <option value="context_explains_difference">Context explains difference</option>
                  <option value="missed_contradiction">Missed contradiction</option>
                  <option value="evidence_issue">Evidence / quotation issue</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Reviewer Note (optional)
                </label>
                <input
                  type="text"
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Optional clinical or textual rationale..."
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded focus:outline-none focus:border-blue-600"
                />
              </div>
            </div>
            {fbError && <div className="text-xs text-rose-700">{fbError}</div>}
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={submittingFb}
                className="px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-700 rounded hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
              >
                {submittingFb ? 'Saving...' : 'Save Feedback'}
              </button>
            </div>
          </form>
        )}
      </div>
    </article>
  );
}
