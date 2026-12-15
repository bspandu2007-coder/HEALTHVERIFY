export function ApiDocsView() {
  return (
    <div className="max-w-[1100px] mx-auto px-6 py-8 space-y-8">
      <div className="bg-white border border-slate-200 rounded-lg p-7">
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
          HealthVerity Backend API Reference
        </h1>
        <p className="mt-2 text-sm text-slate-600 leading-relaxed max-w-3xl">
          All Gemini API calls and document parsers execute strictly on the Node.js Express server.
          Frontend clients communicate exclusively through the endpoints documented below.
        </p>

        <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-4 pt-6 border-t border-slate-200 text-xs">
          <div>
            <div className="font-mono font-semibold text-slate-900">POST /api/analyze</div>
            <p className="text-slate-600 mt-1">
              Accepts 2–6 documents via <code>multipart/form-data</code> (PDF/TXT files, optional{' '}
              <code>urls</code> or <code>documents</code> JSON fields) or{' '}
              <code>application/json</code>.
            </p>
          </div>
          <div>
            <div className="font-mono font-semibold text-slate-900">POST /api/feedback</div>
            <p className="text-slate-600 mt-1">
              Records reviewer feedback on any verified finding (<code>analysisId</code>,{' '}
              <code>findingId</code>, <code>verdict</code>, optional <code>comment</code>).
            </p>
          </div>
          <div>
            <div className="font-mono font-semibold text-slate-900">GET /api/feedback</div>
            <p className="text-slate-600 mt-1">
              Retrieves stored feedback entries (supports optional <code>?analysisId=ANL-...</code>{' '}
              filter).
            </p>
          </div>
          <div>
            <div className="font-mono font-semibold text-slate-900">GET /api/health · GET /api/docs</div>
            <p className="text-slate-600 mt-1">
              Reports server readiness, server-side API key status, and endpoint metadata.
            </p>
          </div>
        </div>
      </div>

      {/* Frontend Fetch Examples */}
      <div className="bg-white border border-slate-200 rounded-lg p-7 space-y-5">
        <h2 className="text-lg font-semibold text-slate-900">
          Calling the API from a Frontend Application
        </h2>

        <div>
          <h3 className="text-xs font-semibold text-slate-700 mb-2">
            1. Upload PDF / TXT Files + Public URLs (multipart/form-data)
          </h3>
          <pre className="p-4 bg-slate-900 text-slate-100 rounded-md text-xs overflow-x-auto leading-relaxed">
{`const formData = new FormData();
for (const file of selectedFiles) {
  formData.append('files', file); // .pdf or .txt (max 10 MB each)
}
formData.append('urls', JSON.stringify(['https://example.org/guideline-a']));
formData.append('documents', JSON.stringify([
  { name: 'Clinic_Leaflet.txt', text: 'Adults should take 600 IU vitamin D daily.' }
]));

const response = await fetch('/api/analyze', {
  method: 'POST',
  body: formData,
});
const analysis = await response.json();`}
          </pre>
        </div>

        <div>
          <h3 className="text-xs font-semibold text-slate-700 mb-2">
            2. Compare Text Documents or URLs (application/json)
          </h3>
          <pre className="p-4 bg-slate-900 text-slate-100 rounded-md text-xs overflow-x-auto leading-relaxed">
{`const response = await fetch('/api/analyze', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    documents: [
      { name: 'Doc_A.txt', text: 'Daily aspirin 81 mg is not recommended for adults >= 60.' },
      { name: 'Doc_B.txt', text: 'Adults aged 50-70 should take daily aspirin 100 mg.' }
    ],
    urls: []
  }),
});
const result = await response.json();`}
          </pre>
        </div>

        <div>
          <h3 className="text-xs font-semibold text-slate-700 mb-2">
            3. Submit Reviewer Feedback (POST /api/feedback)
          </h3>
          <pre className="p-4 bg-slate-900 text-slate-100 rounded-md text-xs overflow-x-auto leading-relaxed">
{`await fetch('/api/feedback', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    analysisId: result.analysisId,
    findingId: result.findings[0].findingId,
    verdict: 'agree',
    comment: 'Direct conflict confirmed between primary prevention guidelines.'
  }),
});`}
          </pre>
        </div>
      </div>

      {/* Running & Deployment Instructions */}
      <div className="bg-white border border-slate-200 rounded-lg p-7 space-y-4">
        <h2 className="text-lg font-semibold text-slate-900">Running & Deploying the Backend</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs text-slate-700 leading-relaxed">
          <div className="space-y-2">
            <div className="font-semibold text-slate-900">Local Development</div>
            <pre className="p-3 bg-slate-50 border border-slate-200 rounded font-mono text-slate-800 overflow-x-auto">
{`export GEMINI_API_KEY="your_server_api_key"
npm install
npm run dev`}
            </pre>
            <p>Runs Express API routes + Vite SPA middleware on port 3000.</p>
          </div>

          <div className="space-y-2">
            <div className="font-semibold text-slate-900">Production Build & Serve</div>
            <pre className="p-3 bg-slate-50 border border-slate-200 rounded font-mono text-slate-800 overflow-x-auto">
{`npm run build
NODE_ENV=production npm start`}
            </pre>
            <p>
              Serves the compiled bundle from <code>dist/</code> alongside <code>/api/analyze</code>{' '}
              and <code>/api/feedback</code> on <code>0.0.0.0:3000</code>.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
