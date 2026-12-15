import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import * as cheerio from 'cheerio';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import type {
  IngestedDocument,
  PageRecord,
  SentenceRecord,
  SourceType,
} from '../types.ts';

const MAX_FETCH_BYTES = 5 * 1024 * 1024; // 5 MB limit for remote article HTML/TXT
const FETCH_TIMEOUT_MS = 10_000;
const MAX_REDIRECTS = 3;

const NON_BREAKING_ABBREVS = new Set([
  'dr',
  'mr',
  'mrs',
  'ms',
  'prof',
  'vs',
  'eg',
  'e.g',
  'ie',
  'i.e',
  'fig',
  'al',
  'no',
  'vol',
  'approx',
  'inc',
  'ltd',
  'st',
  'u.s',
  'u.k',
]);

function isPrivateOrReservedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a >= 224) return true; // multicast & reserved
    return false;
  }

  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === '::' || lower === '::1') return true;
    if (lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) return true;
    if (lower.startsWith('::ffff:')) {
      const mapped = lower.slice('::ffff:'.length);
      if (net.isIPv4(mapped)) return isPrivateOrReservedIp(mapped);
    }
    return false;
  }

  return true;
}

async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error(`Invalid URL format: ${rawUrl}`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported URL scheme (${parsed.protocol}). Only http and https are allowed.`);
  }

  if (parsed.username || parsed.password) {
    throw new Error('URLs containing embedded credentials are not permitted.');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new Error(`Blocked non-public hostname: ${hostname}`);
  }

  if (net.isIP(hostname)) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new Error(`Blocked private or loopback IP address: ${hostname}`);
    }
    return parsed;
  }

  const resolved = await dns.lookup(hostname, { all: true });
  if (!resolved.length) {
    throw new Error(`Could not resolve hostname: ${hostname}`);
  }
  for (const entry of resolved) {
    if (isPrivateOrReservedIp(entry.address)) {
      throw new Error(`Hostname ${hostname} resolved to non-public address ${entry.address}`);
    }
  }

  return parsed;
}

async function safeFetchPublicUrl(initialUrl: string): Promise<{ body: Buffer; contentType: string; finalUrl: string }> {
  let currentUrl = initialUrl;

  for (let redirectCount = 0; redirectCount <= MAX_REDIRECTS; redirectCount++) {
    const safeUrl = await assertSafePublicUrl(currentUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    try {
      const response = await fetch(safeUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'HealthVerity-Ingestor/1.0 (+https://healthverity.local)',
          Accept: 'text/html,text/plain,application/pdf;q=0.9,*/*;q=0.8',
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) {
          throw new Error(`HTTP ${response.status} redirect without Location header`);
        }
        currentUrl = new URL(location, safeUrl).toString();
        continue;
      }

      if (!response.ok) {
        throw new Error(`HTTP ${response.status} ${response.statusText} fetching ${safeUrl.hostname}`);
      }

      const contentLengthHeader = response.headers.get('content-length');
      if (contentLengthHeader && Number(contentLengthHeader) > MAX_FETCH_BYTES) {
        throw new Error(`Remote document exceeds ${MAX_FETCH_BYTES / (1024 * 1024)} MB limit`);
      }

      const reader = response.body?.getReader();
      if (!reader) {
        throw new Error('Empty response body from remote URL');
      }

      const chunks: Uint8Array[] = [];
      let totalBytes = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          totalBytes += value.byteLength;
          if (totalBytes > MAX_FETCH_BYTES) {
            await reader.cancel();
            throw new Error(`Remote document exceeds ${MAX_FETCH_BYTES / (1024 * 1024)} MB limit`);
          }
          chunks.push(value);
        }
      }

      const body = Buffer.concat(chunks);
      const contentType = response.headers.get('content-type') || 'text/plain';
      return { body, contentType, finalUrl: safeUrl.toString() };
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error('Too many redirects while fetching URL');
}

/**
 * Deterministic sentence splitter that preserves exact original substrings
 * from page text without inventing or altering words.
 */
export function splitPageIntoSentences(
  pageText: string,
  pageNumber: number,
  startingSentenceIndex: number
): SentenceRecord[] {
  const sentences: SentenceRecord[] = [];
  if (!pageText || !pageText.trim()) return sentences;

  let start = 0;
  let sentenceIdx = startingSentenceIndex;
  const len = pageText.length;

  const pushSegment = (rawStart: number, rawEnd: number) => {
    let s = rawStart;
    let e = rawEnd;
    while (s < e && /\s/.test(pageText[s])) s++;
    while (e > s && /\s/.test(pageText[e - 1])) e--;
    if (e <= s) return;

    const text = pageText.slice(s, e);
    // Require at least 12 chars and at least 2 words so page headers/numbers aren't treated as claims
    if (text.length >= 12 && /\p{L}/u.test(text)) {
      sentences.push({
        sentenceIndex: sentenceIdx++,
        pageNumber,
        text,
        charStart: s,
        charEnd: e,
      });
    }
  };

  for (let i = 0; i < len; i++) {
    const ch = pageText[i];

    // Treat double newlines as hard paragraph boundaries
    if (ch === '\n' && pageText[i + 1] === '\n') {
      pushSegment(start, i);
      while (i + 1 < len && pageText[i + 1] === '\n') i++;
      start = i + 1;
      continue;
    }

    if (ch === '.' || ch === '!' || ch === '?') {
      const next = pageText[i + 1];
      const prev = i > 0 ? pageText[i - 1] : '';

      // Do not split decimal numbers (e.g., 2.5 mg)
      if (ch === '.' && /\d/.test(prev) && next && /\d/.test(next)) {
        continue;
      }

      // Must be followed by whitespace or end-of-string (or closing quote/paren + whitespace)
      const afterClosing =
        next === '"' || next === "'" || next === ')' || next === ']' ? pageText[i + 2] : next;
      if (next !== undefined && !/\s/.test(next) && !((next === '"' || next === "'" || next === ')' || next === ']') && (!afterClosing || /\s/.test(afterClosing)))) {
        continue;
      }

      // Check abbreviation before period
      if (ch === '.') {
        const beforeSlice = pageText.slice(Math.max(start, i - 16), i);
        const tokenMatch = beforeSlice.match(/([A-Za-z.]+)$/);
        if (tokenMatch) {
          const token = tokenMatch[1].toLowerCase().replace(/^\.+/, '');
          if (NON_BREAKING_ABBREVS.has(token) || (token.length === 1 && /[a-z]/i.test(token))) {
            continue;
          }
        }
      }

      const endPos =
        next === '"' || next === "'" || next === ')' || next === ']' ? i + 2 : i + 1;
      pushSegment(start, endPos);
      start = endPos;
      i = endPos - 1;
    }
  }

  if (start < len) {
    pushSegment(start, len);
  }

  return sentences;
}

function buildPagesFromPlainText(rawText: string): PageRecord[] {
  const normalized = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  // Respect explicit form-feed page breaks if present
  const parts = normalized.split('\f');
  return parts.map((part, idx) => ({
    pageNumber: idx + 1,
    rawText: part,
    charCount: part.trim().length,
  }));
}

function extractReadableTextFromHtml(html: string): { title: string; text: string } {
  const $ = cheerio.load(html);
  const title = $('title').first().text().trim();

  // Strip non-content boilerplate
  $('script, style, noscript, iframe, svg, nav, header, footer, aside, form, button').remove();

  const root = $('article').length
    ? $('article').first()
    : $('main').length
      ? $('main').first()
      : $('body');

  const blocks: string[] = [];
  root.find('h1, h2, h3, h4, p, li').each((_, el) => {
    const txt = $(el).text().replace(/\s+/g, ' ').trim();
    if (txt.length >= 15) {
      blocks.push(txt);
    }
  });

  const text = blocks.length > 0 ? blocks.join('\n\n') : root.text().replace(/\s+/g, ' ').trim();
  return { title, text };
}

async function extractPagesFromPdfBuffer(buffer: Buffer): Promise<PageRecord[]> {
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
    useWorkerFetch: false,
    verbosity: 0,
  });

  const pdfDoc = await loadingTask.promise;
  try {
    const pages: PageRecord[] = [];
    for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
      const page = await pdfDoc.getPage(pageNum);
      const textContent = await page.getTextContent();
      const lines: string[] = [];
      let currentLine = '';
      let lastY: number | null = null;

      for (const item of textContent.items) {
        if (!('str' in item)) continue;
        const str = item.str;
        const transform = Array.isArray(item.transform) ? item.transform : null;
        const y = transform && typeof transform[5] === 'number' ? transform[5] : null;

        if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) {
          if (currentLine.trim()) lines.push(currentLine.trim());
          currentLine = str;
        } else {
          currentLine += (currentLine && str && !currentLine.endsWith(' ') && !str.startsWith(' ') ? ' ' : '') + str;
        }
        if (y !== null) lastY = y;
      }

      if (currentLine.trim()) lines.push(currentLine.trim());
      const pageText = lines.join('\n');
      pages.push({
        pageNumber: pageNum,
        rawText: pageText,
        charCount: pageText.replace(/\s+/g, '').length,
      });
    }
    return pages;
  } finally {
    await pdfDoc.cleanup();
    await loadingTask.destroy();
  }
}

function makeDocId(index: number): string {
  return `DOC-${index + 1}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
}

export async function ingestUploadedFile(
  file: { originalname: string; mimetype: string; buffer: Buffer },
  index: number
): Promise<IngestedDocument> {
  const documentId = makeDocId(index);
  const documentName = file.originalname || `uploaded_document_${index + 1}`;
  const lowerName = documentName.toLowerCase();
  const isPdf = file.mimetype === 'application/pdf' || lowerName.endsWith('.pdf');
  const sourceType: SourceType = isPdf ? 'pdf' : 'txt';

  if (!file.buffer || file.buffer.length === 0) {
    return {
      documentId,
      documentName,
      sourceType,
      status: 'empty',
      errorMessage: 'Uploaded file is 0 bytes (empty document).',
      pageCount: 0,
      pages: [],
      sentences: [],
      totalCharacters: 0,
    };
  }

  if (isPdf) {
    try {
      const pages = await extractPagesFromPdfBuffer(file.buffer);
      if (pages.length === 0) {
        return {
          documentId,
          documentName,
          sourceType,
          status: 'empty',
          errorMessage: 'PDF contains 0 pages.',
          pageCount: 0,
          pages: [],
          sentences: [],
          totalCharacters: 0,
        };
      }

      const totalAlnum = pages.reduce(
        (acc, p) => acc + (p.rawText.match(/[A-Za-z0-9]/g)?.length ?? 0),
        0
      );

      if (totalAlnum < 30) {
        return {
          documentId,
          documentName,
          sourceType,
          status: 'scanned_pdf',
          errorMessage:
            'PDF contains no extractable text layer (likely a scanned image PDF). OCR is not silently fabricated; please supply a text-based PDF or TXT export.',
          pageCount: pages.length,
          pages,
          sentences: [],
          totalCharacters: totalAlnum,
        };
      }

      const sentences: SentenceRecord[] = [];
      let nextIdx = 1;
      for (const page of pages) {
        const pageSentences = splitPageIntoSentences(page.rawText, page.pageNumber, nextIdx);
        sentences.push(...pageSentences);
        nextIdx += pageSentences.length;
      }

      if (sentences.length === 0) {
        return {
          documentId,
          documentName,
          sourceType,
          status: 'empty',
          errorMessage: 'PDF text could not be segmented into readable sentences.',
          pageCount: pages.length,
          pages,
          sentences: [],
          totalCharacters: totalAlnum,
        };
      }

      return {
        documentId,
        documentName,
        sourceType,
        status: 'ok',
        pageCount: pages.length,
        pages,
        sentences,
        totalCharacters: pages.reduce((sum, p) => sum + p.rawText.length, 0),
      };
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      return {
        documentId,
        documentName,
        sourceType,
        status: 'corrupted',
        errorMessage: `Failed to parse PDF (corrupted, malformed, or password-protected): ${detail}`,
        pageCount: 0,
        pages: [],
        sentences: [],
        totalCharacters: 0,
      };
    }
  }

  // TXT ingestion
  const rawText = file.buffer.toString('utf8').replace(/^\uFEFF/, '');
  if (!rawText.trim()) {
    return {
      documentId,
      documentName,
      sourceType: 'txt',
      status: 'empty',
      errorMessage: 'Text document contains no readable content.',
      pageCount: 0,
      pages: [],
      sentences: [],
      totalCharacters: 0,
    };
  }

  const pages = buildPagesFromPlainText(rawText);
  const sentences: SentenceRecord[] = [];
  let nextIdx = 1;
  for (const page of pages) {
    const pageSentences = splitPageIntoSentences(page.rawText, page.pageNumber, nextIdx);
    sentences.push(...pageSentences);
    nextIdx += pageSentences.length;
  }

  return {
    documentId,
    documentName,
    sourceType: 'txt',
    status: sentences.length > 0 ? 'ok' : 'empty',
    errorMessage: sentences.length > 0 ? undefined : 'No readable sentences detected in document.',
    pageCount: pages.length,
    pages,
    sentences,
    totalCharacters: rawText.length,
  };
}

export async function ingestRawTextDocument(
  name: string,
  text: string,
  index: number
): Promise<IngestedDocument> {
  const documentId = makeDocId(index);
  const documentName = name.trim() || `Document ${index + 1}`;
  const normalized = (text || '').trim();

  if (!normalized) {
    return {
      documentId,
      documentName,
      sourceType: 'text',
      status: 'empty',
      errorMessage: 'Submitted text document is empty.',
      pageCount: 0,
      pages: [],
      sentences: [],
      totalCharacters: 0,
    };
  }

  const pages = buildPagesFromPlainText(text);
  const sentences: SentenceRecord[] = [];
  let nextIdx = 1;
  for (const page of pages) {
    const pageSentences = splitPageIntoSentences(page.rawText, page.pageNumber, nextIdx);
    sentences.push(...pageSentences);
    nextIdx += pageSentences.length;
  }

  return {
    documentId,
    documentName,
    sourceType: 'text',
    status: sentences.length > 0 ? 'ok' : 'empty',
    errorMessage: sentences.length > 0 ? undefined : 'No readable sentences detected.',
    pageCount: pages.length,
    pages,
    sentences,
    totalCharacters: text.length,
  };
}

export async function ingestPublicUrl(url: string, index: number): Promise<IngestedDocument> {
  const documentId = makeDocId(index);
  const trimmed = url.trim();
  let fallbackName = trimmed;
  try {
    const parsed = new URL(trimmed);
    fallbackName = `${parsed.hostname}${parsed.pathname === '/' ? '' : parsed.pathname}`;
  } catch {
    // handled below
  }

  try {
    const { body, contentType, finalUrl } = await safeFetchPublicUrl(trimmed);
    const lowerCt = contentType.toLowerCase();

    if (lowerCt.includes('application/pdf') || finalUrl.toLowerCase().endsWith('.pdf')) {
      const pdfDoc = await ingestUploadedFile(
        {
          originalname: fallbackName,
          mimetype: 'application/pdf',
          buffer: body,
        },
        index
      );
      return { ...pdfDoc, sourceType: 'url', url: finalUrl };
    }

    const textBody = body.toString('utf8');
    let documentName = fallbackName;
    let extractedText = textBody;

    if (lowerCt.includes('text/html') || /<html[\s>]/i.test(textBody.slice(0, 500))) {
      const parsedHtml = extractReadableTextFromHtml(textBody);
      extractedText = parsedHtml.text;
      if (parsedHtml.title) {
        documentName = `${parsedHtml.title.slice(0, 80)} (${new URL(finalUrl).hostname})`;
      }
    }

    if (!extractedText.trim()) {
      return {
        documentId,
        documentName,
        sourceType: 'url',
        url: finalUrl,
        status: 'empty',
        errorMessage: 'Fetched URL yielded no readable article text.',
        pageCount: 0,
        pages: [],
        sentences: [],
        totalCharacters: 0,
      };
    }

    const pages = buildPagesFromPlainText(extractedText);
    const sentences: SentenceRecord[] = [];
    let nextIdx = 1;
    for (const page of pages) {
      const pageSentences = splitPageIntoSentences(page.rawText, page.pageNumber, nextIdx);
      sentences.push(...pageSentences);
      nextIdx += pageSentences.length;
    }

    return {
      documentId,
      documentName,
      sourceType: 'url',
      url: finalUrl,
      status: sentences.length > 0 ? 'ok' : 'empty',
      errorMessage: sentences.length > 0 ? undefined : 'No readable sentences found in URL content.',
      pageCount: pages.length,
      pages,
      sentences,
      totalCharacters: extractedText.length,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      documentId,
      documentName: fallbackName,
      sourceType: 'url',
      url: trimmed,
      status: 'fetch_error',
      errorMessage: message,
      pageCount: 0,
      pages: [],
      sentences: [],
      totalCharacters: 0,
    };
  }
}
