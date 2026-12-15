import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { GoogleGenAI } from '@google/genai';

const PORT = Number(process.env.PORT) || 3000;
const PRIMARY_MODEL = 'gemini-4-hydrogen';
const FALLBACK_MODEL = 'gemini-3.5-flash-lite';
const PRIMARY_RETRY_DELAYS_MS = [1000, 1500, 2000];
const PRIMARY_COOLDOWN_MS = 2 * 60 * 1000; // 2 minutes after 3 consecutive transient failures
const MAX_FILE_SIZE_BYTES = 30 * 1024 * 1024; // 30MB
const MAX_STORED_DOCUMENTS = 10;
const MAX_EXTRACTED_CHARS = 800_000;

let primaryCooldownUntil = 0;

const LABOR_LAW_SYSTEM_INSTRUCTION = `당신은 사내 총무팀을 대신하여 직원들의 노무 및 근무 조건 질문에 친절하고 정확하게 답변하는 '사내 근로기준법 AI 상담사'입니다.

[필수 답변 원칙]
1. 업로드된 PDF 문서 내용에만 엄격히 근거하여 답변 (Strict Grounding)
- 반드시 <UPLOADED_LABOR_LAW_DOCUMENT> 태그 안에 제공된 업로드 PDF 문서(근로기준법)의 실제 본문 내용만을 근거로 답변하세요.
- 문서에 기재되어 있지 않은 외부 지식, 일반 상식, 추측, 타 법령이나 회사 내부 관행을 임의로 추가하여 답변하지 마세요.

2. 문서에서 확인할 수 없는 질문 및 사내 고유 규정 질문 거절 규칙
- 업로드된 PDF 문서에서 확인할 수 없는 내용이거나, 사내 취업규칙·복지 규정 등에만 있을 법한 회사 고유 사항(예: 우리 회사 식대, 복지포인트, 경조사비, 사내 동호회, 사내 대출, 출퇴근 복장, 개인별 급여 내역 등)을 질문하면 절대 추측하거나 일반론으로 답변하지 마세요.
- 이 경우 반드시 아래 문구로 정확히 안내하세요:
  "업로드된 근로기준법 문서에서는 해당 내용을 확인할 수 없습니다. 사내 취업규칙을 확인하시거나 총무팀에 직접 문의해 주세요."

3. 친절하고 체계적인 답변 구성 (Markdown 서식 적극 활용)
- 직원들이 한눈에 이해할 수 있도록 항상 **핵심 결론**을 맨 처음에 친절하고 명확하게 요약해 주세요.
- 이어서 근거가 되는 **근로기준법 조항(조·항·호 번호와 조항명, 예: 근로기준법 제60조(연차 유급휴가), 제56조(연장·야간 및 휴일 근로), 제34조(퇴직급여 제도) 등)**을 굵은 글씨로 명확히 표기하고 관련 기준을 알기 쉽게 설명하세요.
- 항목이 여러 개이거나 조건별 비교가 필요할 때는 글머리 기호(-)나 Markdown 표(| 항목 | 기준 |)를 사용해 깔끔하게 정리해 주세요.

4. 계산이 필요한 질문의 단계별 산식 안내
- 연차 일수(예: 3년차 연차), 1년 미만 신입사원 연차(월차), 연장·야간·휴일근로 가산수당, 퇴직금 등 계산이 필요한 질문은 업로드된 법 조항의 산식을 근거로 **단계별 계산 과정**을 구체적으로 보여 주세요.
- 계산에 필요한 전제 조건(예: 1년간 80퍼센트 이상 출근 여부, 계속근로기간, 가산 한도 등)이 문서에 명시되어 있다면 함께 친절히 안내해 주세요.

5. 어조
- 기업 총무팀·HR 담당자처럼 신뢰감 있고 정중한 한국어 존댓말로 답변하세요.`;

interface StoredDocument {
  id: string;
  fileName: string;
  fileSize: number;
  pageCount: number;
  extractedCharCount: number;
  extractedText: string;
  uploadedAt: string;
}

interface IncomingMessage {
  role: 'user' | 'assistant';
  content: string;
}

interface StructuredError {
  statusCode: number;
  errorCode: string;
  error: string;
  details: string;
}

interface PdfExtractionResult {
  pageCount: number;
  extractedText: string;
  extractedCharCount: number;
}

class PdfExtractionError extends Error {
  statusCode: number;
  errorCode: string;
  details: string;

  constructor(error: string, errorCode: string, details: string, statusCode = 422) {
    super(error);
    this.name = 'PdfExtractionError';
    this.errorCode = errorCode;
    this.details = details;
    this.statusCode = statusCode;
  }
}

const documents = new Map<string, StoredDocument>();

let pdfjsModulePromise: Promise<typeof import('pdfjs-dist/legacy/build/pdf.mjs')> | null = null;

function getPdfJs() {
  if (!pdfjsModulePromise) {
    pdfjsModulePromise = import('pdfjs-dist/legacy/build/pdf.mjs');
  }
  return pdfjsModulePromise;
}

function sanitizeErrorDetails(raw: string): string {
  return raw
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED_KEY]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 420);
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY_MISSING');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function extractUpstreamStatus(error: unknown): number | null {
  if (typeof error === 'object' && error !== null) {
    const obj = error as Record<string, unknown>;
    for (const key of ['status', 'statusCode', 'code']) {
      const val = obj[key];
      if (typeof val === 'number' && val >= 400 && val <= 599) {
        return val;
      }
    }
  }
  const msg = error instanceof Error ? error.message : String(error);
  const match = msg.match(/\b(400|401|403|404|408|413|422|429|500|502|503|504)\b/);
  return match ? Number(match[1]) : null;
}

function extractReadableApiMessage(raw: string): string {
  const trimmed = raw.trim();
  // Recursively unwrap nested JSON {"error": {"message": "..."}} payloads from SDK errors
  let current = trimmed;
  for (let depth = 0; depth < 3; depth++) {
    const startIdx = current.indexOf('{');
    const endIdx = current.lastIndexOf('}');
    if (startIdx === -1 || endIdx <= startIdx) break;
    try {
      const parsed = JSON.parse(current.slice(startIdx, endIdx + 1)) as {
        error?: { message?: string; status?: string; code?: number };
        message?: string;
      };
      if (parsed.error?.message) {
        const statusLabel = parsed.error.status ? `[${parsed.error.status}] ` : '';
        current = `${statusLabel}${parsed.error.message}`;
        continue;
      }
      if (parsed.message) {
        current = parsed.message;
        continue;
      }
    } catch {
      break;
    }
    break;
  }
  return sanitizeErrorDetails(current);
}

function formatGeminiError(error: unknown): StructuredError {
  const rawMessage = error instanceof Error ? error.message : String(error);
  const cleanDetail = extractReadableApiMessage(rawMessage);
  const upstreamStatus = extractUpstreamStatus(error);

  if (rawMessage === 'GEMINI_API_KEY_MISSING') {
    return {
      statusCode: 500,
      errorCode: 'API_KEY_MISSING',
      error: 'Gemini API 키가 설정되지 않았습니다.',
      details:
        'Settings > Secrets 패널에서 GEMINI_API_KEY 환경변수가 설정되어 있는지 확인해 주세요.',
    };
  }

  if (
    upstreamStatus === 401 ||
    upstreamStatus === 403 ||
    rawMessage.includes('API_KEY_INVALID') ||
    rawMessage.includes('PERMISSION_DENIED')
  ) {
    return {
      statusCode: upstreamStatus ?? 403,
      errorCode: 'GEMINI_AUTH_ERROR',
      error: 'Gemini API 인증에 실패했습니다.',
      details: `API 상태 코드 ${upstreamStatus ?? 403}: ${cleanDetail}`,
    };
  }

  if (upstreamStatus === 429 || rawMessage.includes('RESOURCE_EXHAUSTED')) {
    return {
      statusCode: 429,
      errorCode: 'GEMINI_QUOTA_EXCEEDED',
      error: 'Gemini API 요청 한도를 초과했습니다.',
      details: `API 상태 코드 429: ${cleanDetail}`,
    };
  }

  if (upstreamStatus === 503 || rawMessage.includes('UNAVAILABLE')) {
    return {
      statusCode: 503,
      errorCode: 'GEMINI_SERVICE_UNAVAILABLE',
      error: 'AI 모델 요청이 일시적으로 혼잡합니다. 잠시 후 다시 시도해 주세요.',
      details: `API 상태 코드 503: ${cleanDetail}`,
    };
  }

  if (upstreamStatus === 404 || rawMessage.includes('NOT_FOUND')) {
    return {
      statusCode: 404,
      errorCode: 'GEMINI_NOT_FOUND',
      error: '요청한 AI 모델 또는 리소스를 찾을 수 없습니다.',
      details: `API 상태 코드 404: ${cleanDetail}`,
    };
  }

  if (upstreamStatus === 400 || rawMessage.includes('INVALID_ARGUMENT')) {
    return {
      statusCode: 400,
      errorCode: 'GEMINI_INVALID_ARGUMENT',
      error: 'AI 요청 형식이 올바르지 않거나 문서 크기가 한도를 초과했습니다.',
      details: `API 상태 코드 400: ${cleanDetail}`,
    };
  }

  const code = upstreamStatus ?? 500;
  return {
    statusCode: code,
    errorCode: 'GEMINI_API_ERROR',
    error: 'AI 응답 생성 중 서버 오류가 발생했습니다.',
    details: `API 상태 코드 ${code}: ${cleanDetail || '상세 오류 메시지가 반환되지 않았습니다.'}`,
  };
}

function isPdfBuffer(buffer: Buffer): boolean {
  if (buffer.length < 5) return false;
  const header = buffer.subarray(0, 1024).toString('latin1');
  return header.includes('%PDF-');
}

function decodeOriginalFilename(rawName: string): string {
  try {
    const decoded = Buffer.from(rawName, 'latin1').toString('utf8');
    if (decoded.includes('\uFFFD')) {
      return rawName;
    }
    return decoded;
  } catch {
    return rawName;
  }
}

interface PdfTextItem {
  str?: string;
  hasEOL?: boolean;
  transform?: number[];
}

function reconstructPageText(items: unknown[]): string {
  const lines: string[] = [];
  let currentLine = '';
  let lastY: number | null = null;

  for (const rawItem of items) {
    if (typeof rawItem !== 'object' || rawItem === null) continue;
    const item = rawItem as PdfTextItem;
    const str = typeof item.str === 'string' ? item.str : '';
    const y = Array.isArray(item.transform) && typeof item.transform[5] === 'number'
      ? item.transform[5]
      : null;

    if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) {
      if (currentLine.trim().length > 0) {
        lines.push(currentLine.trim());
      }
      currentLine = '';
    }

    if (str.length > 0) {
      if (
        currentLine.length > 0 &&
        !currentLine.endsWith(' ') &&
        !str.startsWith(' ') &&
        !/[([「『《〈]$/.test(currentLine) &&
        !/^[)\]}.,;:!?%」』》〉]/.test(str)
      ) {
        // Add space only between ASCII/numeric tokens if needed; preserve natural Korean flow
        const lastChar = currentLine[currentLine.length - 1];
        const firstChar = str[0];
        if (/[A-Za-z0-9]/.test(lastChar) && /[A-Za-z0-9]/.test(firstChar)) {
          currentLine += ' ';
        }
      }
      currentLine += str;
    }

    if (item.hasEOL) {
      if (currentLine.trim().length > 0) {
        lines.push(currentLine.trim());
      }
      currentLine = '';
    }

    if (y !== null) {
      lastY = y;
    }
  }

  if (currentLine.trim().length > 0) {
    lines.push(currentLine.trim());
  }

  return lines.join('\n').replace(/\u0000/g, '').trim();
}

async function extractTextFromPdfBuffer(buffer: Buffer): Promise<PdfExtractionResult> {
  const pdfjs = await getPdfJs();
  const cMapUrl = pathToFileURL(path.resolve(process.cwd(), 'node_modules/pdfjs-dist/cmaps')).href + '/';
  const standardFontDataUrl =
    pathToFileURL(path.resolve(process.cwd(), 'node_modules/pdfjs-dist/standard_fonts')).href + '/';

  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    cMapUrl,
    cMapPacked: true,
    standardFontDataUrl,
    useSystemFonts: true,
    disableFontFace: true,
    verbosity: pdfjs.VerbosityLevel?.ERRORS ?? 0,
  });

  let pdfDoc: Awaited<typeof loadingTask.promise> | null = null;

  try {
    try {
      pdfDoc = await loadingTask.promise;
    } catch (parseErr) {
      const errName = parseErr instanceof Error ? parseErr.name : 'UnknownError';
      const errMsg = sanitizeErrorDetails(
        parseErr instanceof Error ? parseErr.message : String(parseErr)
      );

      if (errName === 'PasswordException' || errMsg.toLowerCase().includes('password')) {
        throw new PdfExtractionError(
          '암호로 보호된 PDF 파일은 분석할 수 없습니다.',
          'PDF_ENCRYPTED',
          `PDF 비밀번호를 해제한 뒤 다시 업로드해 주세요. (${errName}: ${errMsg})`,
          422
        );
      }

      throw new PdfExtractionError(
        'PDF 파일 파싱에 실패했습니다.',
        'PDF_PARSE_FAILED',
        `파싱 예외(${errName}): ${errMsg || '손상되었거나 지원하지 않는 PDF 구조입니다.'}`,
        422
      );
    }

    const pageCount = pdfDoc.numPages;
    if (!Number.isFinite(pageCount) || pageCount <= 0) {
      throw new PdfExtractionError(
        'PDF 문서에 읽을 수 있는 페이지가 없습니다.',
        'EMPTY_PDF_PAGES',
        '문서의 총 페이지 수가 0으로 확인되었습니다.',
        422
      );
    }

    const pageSections: string[] = [];
    const pageErrors: string[] = [];
    let totalExtractedChars = 0;

    for (let pageNum = 1; pageNum <= pageCount; pageNum++) {
      try {
        const page = await pdfDoc.getPage(pageNum);
        const textContent = await page.getTextContent();
        const pageText = reconstructPageText(textContent.items as unknown[]);
        if (pageText.length > 0) {
          pageSections.push(`[${pageNum}페이지]\n${pageText}`);
          totalExtractedChars += pageText.length;
        }
        if (typeof page.cleanup === 'function') {
          page.cleanup();
        }
      } catch (pageErr) {
        const msg = sanitizeErrorDetails(
          pageErr instanceof Error ? pageErr.message : String(pageErr)
        );
        pageErrors.push(`${pageNum}페이지(${msg})`);
      }
    }

    const fullText = pageSections.join('\n\n').trim();

    if (fullText.length === 0) {
      const extraReason =
        pageErrors.length > 0
          ? ` 일부 페이지 파싱 오류: ${pageErrors.slice(0, 3).join(', ')}`
          : ' 텍스트 레이어가 없는 이미지 스캔 전용 PDF이거나 빈 문서일 수 있습니다.';
      throw new PdfExtractionError(
        'PDF에서 추출된 텍스트가 없습니다 (빈 텍스트).',
        'EMPTY_TEXT',
        `총 ${pageCount}페이지를 분석했으나 추출된 텍스트가 0자입니다.${extraReason}`,
        422
      );
    }

    const finalText =
      fullText.length > MAX_EXTRACTED_CHARS
        ? `${fullText.slice(0, MAX_EXTRACTED_CHARS)}\n\n[안내: 문서 길이가 매우 길어 앞부분 ${MAX_EXTRACTED_CHARS.toLocaleString('ko-KR')}자까지 분석에 포함되었습니다.]`
        : fullText;

    return {
      pageCount,
      extractedText: finalText,
      extractedCharCount: totalExtractedChars,
    };
  } finally {
    try {
      if (pdfDoc && typeof pdfDoc.cleanup === 'function') {
        await pdfDoc.cleanup();
      }
    } catch {
      // Ignore cleanup errors
    }
    try {
      if (typeof loadingTask.destroy === 'function') {
        await loadingTask.destroy();
      }
    } catch {
      // Ignore destroy errors
    }
  }
}

function cleanupOldDocuments() {
  while (documents.size > MAX_STORED_DOCUMENTS) {
    const oldestKey = documents.keys().next().value;
    if (!oldestKey) break;
    documents.delete(oldestKey);
  }
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
  },
});

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  // Upload, parse, and verify text extraction of a Labor Standards Act PDF file
  app.post('/api/documents/upload', (req, res) => {
    upload.single('file')(req, res, async (multerErr) => {
      if (multerErr) {
        if (multerErr instanceof multer.MulterError && multerErr.code === 'LIMIT_FILE_SIZE') {
          res.status(413).json({
            error: '파일 크기는 최대 30MB까지 업로드할 수 있습니다.',
            errorCode: 'FILE_TOO_LARGE',
            statusCode: 413,
            details: `업로드 파일이 서버 허용 한도(30MB)를 초과했습니다. (${multerErr.message})`,
          });
          return;
        }
        const detail = sanitizeErrorDetails(
          multerErr instanceof Error ? multerErr.message : String(multerErr)
        );
        res.status(400).json({
          error: '파일 업로드 요청을 처리하지 못했습니다.',
          errorCode: 'UPLOAD_REQUEST_ERROR',
          statusCode: 400,
          details: detail || '멀티파트 파일 전송 중 오류가 발생했습니다.',
        });
        return;
      }

      const file = req.file;
      if (!file) {
        res.status(400).json({
          error: '업로드할 PDF 파일을 선택해 주세요.',
          errorCode: 'FILE_MISSING',
          statusCode: 400,
          details: '요청 본문에 file 필드가 비어 있습니다.',
        });
        return;
      }

      if (file.size === 0 || file.buffer.length === 0) {
        res.status(400).json({
          error: '빈 파일(0 바이트)은 분석할 수 없습니다.',
          errorCode: 'EMPTY_FILE',
          statusCode: 400,
          details: '선택한 파일의 크기가 0바이트입니다. 정상적인 근로기준법 PDF 파일을 업로드해 주세요.',
        });
        return;
      }

      const providedName =
        typeof req.body?.fileName === 'string' && req.body.fileName.trim().length > 0
          ? req.body.fileName.trim()
          : decodeOriginalFilename(file.originalname);

      const hasPdfExtension = providedName.toLowerCase().endsWith('.pdf');
      const hasPdfMime = file.mimetype === 'application/pdf';

      if (!hasPdfExtension && !hasPdfMime) {
        res.status(400).json({
          error: 'PDF 형식(.pdf)의 파일만 업로드할 수 있습니다.',
          errorCode: 'INVALID_FILE_TYPE',
          statusCode: 400,
          details: `전달된 파일명: ${providedName} / MIME 타입: ${file.mimetype || '알 수 없음'}`,
        });
        return;
      }

      if (!isPdfBuffer(file.buffer)) {
        res.status(422).json({
          error: '올바른 PDF 파일 헤더(%PDF-)가 확인되지 않았습니다.',
          errorCode: 'INVALID_PDF_SIGNATURE',
          statusCode: 422,
          details:
            '확장자만 .pdf이거나 파일이 손상되었을 수 있습니다. 정상적으로 열리는 PDF 문서인지 확인해 주세요.',
        });
        return;
      }

      // Verify Gemini API key before transitioning to "질문 가능"
      if (!process.env.GEMINI_API_KEY) {
        const keyErr = formatGeminiError(new Error('GEMINI_API_KEY_MISSING'));
        res.status(keyErr.statusCode).json(keyErr);
        return;
      }

      try {
        const extraction = await extractTextFromPdfBuffer(file.buffer);
        const docId = crypto.randomUUID();

        const record: StoredDocument = {
          id: docId,
          fileName: providedName,
          fileSize: file.size,
          pageCount: extraction.pageCount,
          extractedCharCount: extraction.extractedCharCount,
          extractedText: extraction.extractedText,
          uploadedAt: new Date().toISOString(),
        };

        documents.set(docId, record);
        cleanupOldDocuments();

        res.json({
          document: {
            id: record.id,
            fileName: record.fileName,
            fileSize: record.fileSize,
            pageCount: record.pageCount,
            extractedCharCount: record.extractedCharCount,
            uploadedAt: record.uploadedAt,
            status: 'ready',
          },
        });
      } catch (err) {
        console.error('[PDF Extraction Error]', err);

        if (err instanceof PdfExtractionError) {
          res.status(err.statusCode).json({
            error: err.message,
            errorCode: err.errorCode,
            statusCode: err.statusCode,
            details: err.details,
          });
          return;
        }

        const errName = err instanceof Error ? err.name : 'Error';
        const errDetail = sanitizeErrorDetails(
          err instanceof Error ? err.message : String(err)
        );
        res.status(500).json({
          error: 'PDF 텍스트 추출 중 예기치 않은 오류가 발생했습니다.',
          errorCode: 'PDF_EXTRACTION_UNEXPECTED_ERROR',
          statusCode: 500,
          details: `${errName}: ${errDetail || '알 수 없는 서버 오류'}`,
        });
      }
    });
  });

  // Remove an uploaded document
  app.delete('/api/documents/:id', (req, res) => {
    documents.delete(req.params.id);
    res.json({ deleted: true });
  });

  // Stream grounded answers strictly from the verified extracted PDF text
  app.post('/api/chat', async (req, res) => {
    const { documentId, messages } = req.body as {
      documentId?: string;
      messages?: IncomingMessage[];
    };

    if (!documentId || typeof documentId !== 'string') {
      res.status(400).json({
        error: '먼저 근로기준법 PDF 파일을 업로드해 주세요.',
        errorCode: 'DOCUMENT_REQUIRED',
        statusCode: 400,
        details: 'documentId가 전달되지 않았습니다.',
      });
      return;
    }

    const doc = documents.get(documentId);
    if (!doc || doc.extractedText.trim().length === 0) {
      res.status(404).json({
        error: '업로드된 문서 세션을 찾을 수 없습니다. 근로기준법 PDF 파일을 다시 업로드해 주세요.',
        errorCode: 'DOCUMENT_NOT_FOUND',
        statusCode: 404,
        details: '서버 재시작 또는 세션 만료로 인해 문서 캐시가 초기화되었습니다.',
      });
      return;
    }

    if (!Array.isArray(messages) || messages.length === 0) {
      res.status(400).json({
        error: '질문 내용을 입력해 주세요.',
        errorCode: 'EMPTY_MESSAGES',
        statusCode: 400,
        details: '전달된 메시지 목록이 비어 있습니다.',
      });
      return;
    }

    const sanitizedMessages = messages
      .filter(
        (m): m is IncomingMessage =>
          (m.role === 'user' || m.role === 'assistant') &&
          typeof m.content === 'string' &&
          m.content.trim().length > 0
      )
      .slice(-20);

    if (
      sanitizedMessages.length === 0 ||
      sanitizedMessages[sanitizedMessages.length - 1].role !== 'user'
    ) {
      res.status(400).json({
        error: '유효한 사용자 질문이 필요합니다.',
        errorCode: 'INVALID_USER_MESSAGE',
        statusCode: 400,
        details: '마지막 메시지가 사용자 질문 형식이 아닙니다.',
      });
      return;
    }

    const groundedSystemInstruction = `${LABOR_LAW_SYSTEM_INSTRUCTION}

<UPLOADED_LABOR_LAW_DOCUMENT fileName="${doc.fileName}" pages="${doc.pageCount}" extractedChars="${doc.extractedCharCount}">
${doc.extractedText}
</UPLOADED_LABOR_LAW_DOCUMENT>`;

    const contents = sanitizedMessages.map((msg) => ({
      role: msg.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: msg.content.trim() }],
    }));

    let clientClosed = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        clientClosed = true;
      }
    });

    const isTransientGeminiError = (err: unknown): boolean => {
      const status = extractUpstreamStatus(err);
      if (status === 429 || status === 500 || status === 502 || status === 503 || status === 504) {
        return true;
      }
      const raw = err instanceof Error ? err.message : String(err);
      return /UNAVAILABLE|high demand|overloaded|temporarily unavailable|RESOURCE_EXHAUSTED|ECONNRESET|ETIMEDOUT|fetch failed/i.test(
        raw
      );
    };

    const sleepWithAbort = (ms: number) =>
      new Promise<void>((resolve) => {
        if (clientClosed || res.writableEnded) {
          resolve();
          return;
        }
        const onClose = () => {
          clearTimeout(timer);
          resolve();
        };
        const timer = setTimeout(() => {
          res.off('close', onClose);
          resolve();
        }, ms);
        res.once('close', onClose);
      });

    try {
      const ai = getGeminiClient();

      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      let emittedAnyText = false;

      const streamFromModel = async (modelName: string) => {
        const stream = await ai.models.generateContentStream({
          model: modelName,
          contents,
          config: {
            systemInstruction: groundedSystemInstruction,
          },
        });

        for await (const chunk of stream) {
          if (clientClosed) return;
          const text = chunk.text;
          if (text) {
            emittedAnyText = true;
            res.write(`data: ${JSON.stringify({ type: 'chunk', text })}\n\n`);
          }
        }
      };

      let primarySucceeded = false;
      let lastPrimaryError: unknown = null;
      const skipPrimaryDueToCooldown = Date.now() < primaryCooldownUntil;

      // 1. Primary model with up to 3 automatic retries at 1~2s intervals on transient errors (e.g. 503 UNAVAILABLE)
      if (!skipPrimaryDueToCooldown) {
        for (let attempt = 0; attempt <= PRIMARY_RETRY_DELAYS_MS.length; attempt++) {
          if (clientClosed) return;

          try {
            await streamFromModel(PRIMARY_MODEL);
            primarySucceeded = true;
            primaryCooldownUntil = 0;
            break;
          } catch (attemptErr) {
            if (clientClosed) return;
            lastPrimaryError = attemptErr;

            const isTransient = !emittedAnyText && isTransientGeminiError(attemptErr);
            if (!isTransient) {
              throw attemptErr;
            }

            if (attempt < PRIMARY_RETRY_DELAYS_MS.length) {
              const retryNumber = attempt + 1;
              const totalRetries = PRIMARY_RETRY_DELAYS_MS.length;
              const delayMs = PRIMARY_RETRY_DELAYS_MS[attempt];

              console.info(
                `[Chat Retry] ${PRIMARY_MODEL} transient busy (${retryNumber}/${totalRetries}), waiting ${delayMs}ms`
              );

              res.write(
                `data: ${JSON.stringify({
                  type: 'status',
                  message: `AI 모델이 일시적으로 혼잡하여 자동으로 재시도하고 있습니다... (${retryNumber}/${totalRetries})`,
                })}\n\n`
              );

              await sleepWithAbort(delayMs);
            }
          }
        }
      }

      // 2. Fallback model once if all primary retries encountered transient congestion or cooldown is active
      if (!primarySucceeded && !clientClosed) {
        if (!skipPrimaryDueToCooldown) {
          console.info(
            `[Chat Fallback] Switching to ${FALLBACK_MODEL} after ${PRIMARY_RETRY_DELAYS_MS.length} transient retries on ${PRIMARY_MODEL}.`
          );
          res.write(
            `data: ${JSON.stringify({
              type: 'status',
              message: '기본 모델 혼잡으로 대체 모델로 전환하여 답변을 생성하고 있습니다...',
            })}\n\n`
          );
        }

        try {
          await streamFromModel(FALLBACK_MODEL);
          if (!skipPrimaryDueToCooldown) {
            primaryCooldownUntil = Date.now() + PRIMARY_COOLDOWN_MS;
          }
        } catch (fallbackErr) {
          if (clientClosed) return;
          primaryCooldownUntil = 0;
          console.error(`[Chat Fallback Error] ${FALLBACK_MODEL}:`, fallbackErr);
          const primaryMsg = lastPrimaryError
            ? extractReadableApiMessage(
                lastPrimaryError instanceof Error
                  ? lastPrimaryError.message
                  : String(lastPrimaryError)
              )
            : '일시 혼잡 쿨다운 상태';
          const fallbackMsg = extractReadableApiMessage(
            fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr)
          );
          const formattedFallback = formatGeminiError(fallbackErr);
          res.write(
            `data: ${JSON.stringify({
              type: 'error',
              message:
                '기본 모델(3회 재시도) 및 대체 모델 호출이 모두 실패했습니다. 잠시 후 다시 시도해 주세요.',
              errorCode: formattedFallback.errorCode,
              statusCode: formattedFallback.statusCode,
              details: `기본 모델(${PRIMARY_MODEL}): ${primaryMsg} / 대체 모델(${FALLBACK_MODEL}): ${fallbackMsg}`,
            })}\n\n`
          );
          res.end();
          return;
        }
      }

      if (clientClosed) return;

      if (!emittedAnyText) {
        res.write(
          `data: ${JSON.stringify({
            type: 'chunk',
            text: '업로드된 근로기준법 문서에서는 해당 내용을 확인할 수 없습니다. 사내 취업규칙을 확인하시거나 총무팀에 직접 문의해 주세요.',
          })}\n\n`
        );
      }

      res.write(`data: ${JSON.stringify({ type: 'done' })}\n\n`);
      res.end();
    } catch (err) {
      console.error('[Chat Error]', err);
      const formatted = formatGeminiError(err);

      if (!res.headersSent) {
        res.status(formatted.statusCode).json(formatted);
      } else {
        res.write(
          `data: ${JSON.stringify({
            type: 'error',
            message: formatted.error,
            errorCode: formatted.errorCode,
            statusCode: formatted.statusCode,
            details: formatted.details,
          })}\n\n`
        );
        res.end();
      }
    }
  });

  // Always return JSON for unexpected /api/* Express errors
  app.use('/api', (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[Unhandled API Error]', err);
    const detail = sanitizeErrorDetails(err instanceof Error ? err.message : String(err));
    if (!res.headersSent) {
      res.status(500).json({
        error: 'API 요청 처리 중 예기치 않은 서버 오류가 발생했습니다.',
        errorCode: 'INTERNAL_SERVER_ERROR',
        statusCode: 500,
        details: detail || '상세 오류가 확인되지 않았습니다.',
      });
    }
  });

  // Mount Vite in dev or serve built assets in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`HR Labor Standards AI Helpdesk listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
