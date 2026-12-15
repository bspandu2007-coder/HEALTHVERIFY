import { useState } from 'react';
import { ApiDocsView } from './components/ApiDocsView';
import { ArchitectureView } from './components/ArchitectureView';
import { WorkbenchView, type StagedInputItem } from './components/WorkbenchView';
import { SAMPLE_DOCUMENTS } from './data/sampleDocuments';
import type { AnalysisResponse } from './types';

type ActiveView = 'workbench' | 'architecture' | 'api';

export default function App() {
  const [activeView, setActiveView] = useState<ActiveView>('workbench');
  const [stagedItems, setStagedItems] = useState<StagedInputItem[]>([]);
  const [analysis, setAnalysis] = useState<AnalysisResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLoadSample = () => {
    setStagedItems(
      SAMPLE_DOCUMENTS.map((doc, idx) => ({
        id: `sample-${idx}-${Date.now()}`,
        kind: 'text',
        name: doc.name,
        text: doc.text,
      }))
    );
    setError(null);
    setActiveView('workbench');
  };

  const handleRunAnalysis = async () => {
    if (stagedItems.length < 2 || stagedItems.length > 6) {
      setError('Please stage between 2 and 6 documents before running analysis.');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const files = stagedItems.filter((i) => i.kind === 'file' && i.file);
      const urls = stagedItems.filter((i) => i.kind === 'url' && i.url).map((i) => i.url!);
      const textDocuments = stagedItems
        .filter((i) => i.kind === 'text' && i.text)
        .map((i) => ({ name: i.name, text: i.text! }));

      let response: Response;
      if (files.length > 0) {
        const formData = new FormData();
        for (const f of files) {
          if (f.file) formData.append('files', f.file);
        }
        if (urls.length > 0) formData.append('urls', JSON.stringify(urls));
        if (textDocuments.length > 0) {
          formData.append('documents', JSON.stringify(textDocuments));
        }
        response = await fetch('/api/analyze', {
          method: 'POST',
          body: formData,
        });
      } else {
        response = await fetch('/api/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ urls, documents: textDocuments }),
        });
      }

      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error || `Analysis failed with HTTP ${response.status}.`);
      }

      setAnalysis(payload as AnalysisResponse);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete document comparison.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* 3-Zone Top Bar Contract */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-[1400px] mx-auto flex items-center justify-between gap-8 px-6 py-3.5">
          {/* Zone 1: Single-element wordmark */}
          <button
            type="button"
            onClick={() => setActiveView('workbench')}
            className="text-lg font-display font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            HealthVerity
          </button>

          {/* Zone 2: Clean single-line text navigation */}
          <nav className="flex items-center gap-6 text-sm font-medium text-slate-600">
            <button
              type="button"
              onClick={() => setActiveView('workbench')}
              className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                activeView === 'workbench'
                  ? 'text-slate-900 underline underline-offset-8 decoration-blue-700 decoration-2'
                  : 'hover:text-slate-900'
              }`}
            >
              Workbench
            </button>
            <button
              type="button"
              onClick={() => setActiveView('architecture')}
              className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                activeView === 'architecture'
                  ? 'text-slate-900 underline underline-offset-8 decoration-blue-700 decoration-2'
                  : 'hover:text-slate-900'
              }`}
            >
              Pipeline
            </button>
            <button
              type="button"
              onClick={() => setActiveView('api')}
              className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                activeView === 'api'
                  ? 'text-slate-900 underline underline-offset-8 decoration-blue-700 decoration-2'
                  : 'hover:text-slate-900'
              }`}
            >
              API Docs
            </button>
          </nav>

          {/* Zone 3: Single Primary Action */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={stagedItems.length >= 2 ? handleRunAnalysis : handleLoadSample}
              disabled={loading}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-md hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
            >
              {loading
                ? 'Analyzing...'
                : stagedItems.length >= 2
                  ? 'Run Analysis'
                  : 'Load Sample Corpus'}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {activeView === 'workbench' && (
          <WorkbenchView
            stagedItems={stagedItems}
            setStagedItems={setStagedItems}
            analysis={analysis}
            loading={loading}
            error={error}
            onRunAnalysis={handleRunAnalysis}
            onLoadSample={handleLoadSample}
          />
        )}
        {activeView === 'architecture' && <ArchitectureView />}
        {activeView === 'api' && <ApiDocsView />}
      </main>

      <footer className="bg-white border-t border-slate-200 py-4 px-6 mt-12">
        <div className="max-w-[1400px] mx-auto flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
          <span>HealthVerity — Health Claim Contradiction Checker</span>
          <span>Textual consistency analysis only · Not medical advice or diagnosis</span>
        </div>
      </footer>
    </div>
  );
}
