import React, { useCallback, useRef, useState } from 'react';
import { Menu, RotateCcw } from 'lucide-react';
import { Sidebar } from './components/Sidebar';
import { ChatMessageList } from './components/ChatMessageList';
import { ChatInput } from './components/ChatInput';
import type { ApiErrorInfo, ChatMessage, UploadedDocument } from './types/chat';

const MAX_CLIENT_FILE_SIZE = 30 * 1024 * 1024; // 30MB

function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function stripHtmlTags(input: string): string {
  return input
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function parseErrorResponse(
  response: Response,
  fallbackMessage: string
): Promise<ApiErrorInfo> {
  const rawText = await response.text().catch(() => '');

  try {
    const parsed = JSON.parse(rawText) as {
      error?: string;
      message?: string;
      errorCode?: string;
      statusCode?: number;
      details?: string;
    };
    if (parsed && (parsed.error || parsed.message || parsed.details)) {
      return {
        message: parsed.error || parsed.message || fallbackMessage,
        errorCode: parsed.errorCode || `HTTP_${response.status}`,
        statusCode: parsed.statusCode || response.status,
        details: parsed.details,
      };
    }
  } catch {
    // Non-JSON response (e.g., proxy 413/502/504 HTML page)
  }

  const plainSnippet = stripHtmlTags(rawText).slice(0, 220);

  let statusHint = fallbackMessage;
  if (response.status === 413) {
    statusHint = '업로드 파일 용량이 서버 허용 한도를 초과했습니다.';
  } else if (response.status === 502 || response.status === 503 || response.status === 504) {
    statusHint = '서버 응답 지연 또는 게이트웨이 오류가 발생했습니다.';
  }

  return {
    message: statusHint,
    errorCode: `HTTP_${response.status}`,
    statusCode: response.status,
    details: plainSnippet
      ? `서버 원문 응답(${response.status} ${response.statusText}): ${plainSnippet}`
      : `서버가 JSON 형식이 아닌 HTTP ${response.status} ${response.statusText} 응답을 반환했습니다.`,
  };
}

function isValidReadyDocument(doc: unknown): doc is UploadedDocument {
  if (typeof doc !== 'object' || doc === null) return false;
  const candidate = doc as Partial<UploadedDocument>;
  return (
    typeof candidate.id === 'string' &&
    candidate.id.length > 0 &&
    typeof candidate.fileName === 'string' &&
    candidate.status === 'ready' &&
    typeof candidate.pageCount === 'number' &&
    candidate.pageCount > 0 &&
    typeof candidate.extractedCharCount === 'number' &&
    candidate.extractedCharCount > 0
  );
}

const DEFAULT_LOADING_MESSAGE = '근로기준법 조항을 확인하고 있습니다...';

export default function App() {
  const [document, setDocument] = useState<UploadedDocument | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadingFileName, setUploadingFileName] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<ApiErrorInfo | null>(null);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isWaitingFirstChunk, setIsWaitingFirstChunk] = useState(false);
  const [loadingStatusMessage, setLoadingStatusMessage] = useState(DEFAULT_LOADING_MESSAGE);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  const globalFileInputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const handleUploadFile = useCallback(
    async (file: File) => {
      setUploadError(null);

      const isPdf =
        file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
      if (!isPdf) {
        setUploadError({
          message: 'PDF 형식(.pdf)의 파일만 업로드할 수 있습니다.',
          errorCode: 'INVALID_FILE_TYPE',
          details: `선택된 파일: ${file.name} (${file.type || 'MIME 미확인'})`,
        });
        return;
      }

      if (file.size === 0) {
        setUploadError({
          message: '빈 파일(0 바이트)은 분석할 수 없습니다.',
          errorCode: 'EMPTY_FILE',
          details: `선택된 파일(${file.name})의 크기가 0바이트입니다.`,
        });
        return;
      }

      if (file.size > MAX_CLIENT_FILE_SIZE) {
        setUploadError({
          message: '파일 크기는 최대 30MB까지 업로드할 수 있습니다.',
          errorCode: 'FILE_TOO_LARGE',
          details: `선택된 파일 크기: ${(file.size / (1024 * 1024)).toFixed(2)} MB`,
        });
        return;
      }

      // Abort any active stream and clear current ready status until new document is verified
      abortControllerRef.current?.abort();
      setIsGenerating(false);
      setIsWaitingFirstChunk(false);

      const previousDocId = document?.id;
      setDocument(null);
      setMessages([]);
      setIsUploading(true);
      setUploadingFileName(file.name);

      if (previousDocId) {
        fetch(`/api/documents/${encodeURIComponent(previousDocId)}`, {
          method: 'DELETE',
        }).catch(() => {
          // Best-effort cleanup of previous document
        });
      }

      try {
        const formData = new FormData();
        formData.append('file', file);
        formData.append('fileName', file.name);

        const response = await fetch('/api/documents/upload', {
          method: 'POST',
          body: formData,
        });

        if (!response.ok) {
          const parsedErr = await parseErrorResponse(
            response,
            'PDF 문서 분석 요청이 실패했습니다.'
          );
          setUploadError(parsedErr);
          return;
        }

        const rawText = await response.text();
        let data: { document?: unknown; error?: string; errorCode?: string; details?: string };
        try {
          data = JSON.parse(rawText) as {
            document?: unknown;
            error?: string;
            errorCode?: string;
            details?: string;
          };
        } catch {
          setUploadError({
            message: '서버 분석 응답 형식을 해석할 수 없습니다.',
            errorCode: 'INVALID_JSON_RESPONSE',
            statusCode: response.status,
            details: `응답 본문 일부: ${stripHtmlTags(rawText).slice(0, 200)}`,
          });
          return;
        }

        // Only transition to "질문 가능" when server confirms real extracted pages & characters
        if (!isValidReadyDocument(data.document)) {
          setUploadError({
            message: data.error || 'PDF 텍스트 추출 결과를 확인할 수 없습니다.',
            errorCode: data.errorCode || 'INCOMPLETE_ANALYSIS',
            statusCode: response.status,
            details:
              data.details ||
              '서버에서 추출된 페이지 수 또는 텍스트 글자 수 검증을 통과하지 못했습니다.',
          });
          return;
        }

        setDocument(data.document);
        setMessages([]);
      } catch (err) {
        const errName = err instanceof Error ? err.name : 'NetworkError';
        const errMessage = err instanceof Error ? err.message : String(err);
        setUploadError({
          message: '서버와 통신하는 중 네트워크 오류가 발생했습니다.',
          errorCode: 'NETWORK_ERROR',
          details: `${errName}: ${errMessage}`,
        });
      } finally {
        setIsUploading(false);
        setUploadingFileName(null);
      }
    },
    [document?.id]
  );

  const handleRemoveDocument = useCallback(() => {
    abortControllerRef.current?.abort();
    const docId = document?.id;
    setDocument(null);
    setMessages([]);
    setUploadError(null);
    setIsGenerating(false);
    setIsWaitingFirstChunk(false);

    if (docId) {
      fetch(`/api/documents/${encodeURIComponent(docId)}`, {
        method: 'DELETE',
      }).catch(() => {
        // Best-effort cleanup
      });
    }
  }, [document?.id]);

  const handleResetConversation = useCallback(() => {
    abortControllerRef.current?.abort();
    setMessages([]);
    setIsGenerating(false);
    setIsWaitingFirstChunk(false);
  }, []);

  const streamAnswer = useCallback(
    async (activeDocId: string, historyForRequest: ChatMessage[]) => {
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setIsGenerating(true);
      setIsWaitingFirstChunk(true);
      setLoadingStatusMessage(DEFAULT_LOADING_MESSAGE);

      const assistantMsgId = createId();
      let hasInsertedAssistant = false;
      let accumulatedText = '';

      const setAssistantError = (errInfo: ApiErrorInfo) => {
        setMessages((prev) => {
          if (hasInsertedAssistant) {
            return prev.map((m) =>
              m.id === assistantMsgId
                ? { ...m, content: errInfo.message, isError: true, errorInfo: errInfo }
                : m
            );
          }
          return [
            ...prev,
            {
              id: assistantMsgId,
              role: 'assistant',
              content: errInfo.message,
              timestamp: new Date().toISOString(),
              isError: true,
              errorInfo: errInfo,
            },
          ];
        });
      };

      try {
        const payloadMessages = historyForRequest
          .filter((m) => !m.isError)
          .map((m) => ({
            role: m.role,
            content: m.content,
          }));

        const fetchChatWithRetry = async (): Promise<Response> => {
          const clientRetryDelays = [1200, 2500];
          for (let attempt = 0; attempt <= clientRetryDelays.length; attempt++) {
            const res = await fetch('/api/chat', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                documentId: activeDocId,
                messages: payloadMessages,
              }),
              signal: controller.signal,
            });

            const isTransientHttp =
              res.status === 502 || res.status === 503 || res.status === 504;
            if (!isTransientHttp || attempt === clientRetryDelays.length) {
              return res;
            }

            setLoadingStatusMessage(
              `AI 서버가 일시적으로 혼잡하여 자동으로 재시도하고 있습니다... (${attempt + 1}/${clientRetryDelays.length})`
            );
            await new Promise<void>((resolve, reject) => {
              const timer = setTimeout(resolve, clientRetryDelays[attempt]);
              controller.signal.addEventListener(
                'abort',
                () => {
                  clearTimeout(timer);
                  reject(new DOMException('Aborted', 'AbortError'));
                },
                { once: true }
              );
            });
          }
          throw new Error('재시도 후에도 서버에 연결하지 못했습니다.');
        };

        const response = await fetchChatWithRetry();

        if (!response.ok) {
          const parsedErr = await parseErrorResponse(
            response,
            '답변 생성 요청이 실패했습니다.'
          );
          setAssistantError(parsedErr);
          return;
        }

        if (!response.body) {
          setAssistantError({
            message: '서버 응답 스트림을 읽을 수 없습니다.',
            errorCode: 'STREAM_UNAVAILABLE',
            statusCode: response.status,
          });
          return;
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const events = buffer.split('\n\n');
          buffer = events.pop() ?? '';

          for (const rawEvent of events) {
            const dataLine = rawEvent
              .split('\n')
              .find((line) => line.startsWith('data: '));
            if (!dataLine) continue;

            const jsonText = dataLine.slice(6).trim();
            if (!jsonText) continue;

            let parsed: {
              type?: string;
              text?: string;
              message?: string;
              errorCode?: string;
              statusCode?: number;
              details?: string;
            };
            try {
              parsed = JSON.parse(jsonText) as typeof parsed;
            } catch {
              continue;
            }

            if (parsed.type === 'status' && typeof parsed.message === 'string') {
              setLoadingStatusMessage(parsed.message);
            } else if (parsed.type === 'chunk' && typeof parsed.text === 'string') {
              accumulatedText += parsed.text;
              if (!hasInsertedAssistant) {
                hasInsertedAssistant = true;
                setIsWaitingFirstChunk(false);
                setLoadingStatusMessage(DEFAULT_LOADING_MESSAGE);
                setMessages((prev) => [
                  ...prev,
                  {
                    id: assistantMsgId,
                    role: 'assistant',
                    content: accumulatedText,
                    timestamp: new Date().toISOString(),
                  },
                ]);
              } else {
                const currentSnapshot = accumulatedText;
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantMsgId ? { ...m, content: currentSnapshot } : m
                  )
                );
              }
            } else if (parsed.type === 'error') {
              setAssistantError({
                message: parsed.message || '답변 생성 중 오류가 발생했습니다.',
                errorCode: parsed.errorCode,
                statusCode: parsed.statusCode,
                details: parsed.details,
              });
              return;
            }
          }
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        const errName = err instanceof Error ? err.name : 'Error';
        const errMessage = err instanceof Error ? err.message : String(err);
        setAssistantError({
          message: '답변을 불러오는 중 네트워크 오류가 발생했습니다.',
          errorCode: 'CHAT_NETWORK_ERROR',
          details: `${errName}: ${errMessage}`,
        });
      } finally {
        setIsWaitingFirstChunk(false);
        setIsGenerating(false);
        setLoadingStatusMessage(DEFAULT_LOADING_MESSAGE);
      }
    },
    []
  );

  const handleSendMessage = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || !document || isUploading || isGenerating) return;

      const userMessage: ChatMessage = {
        id: createId(),
        role: 'user',
        content: trimmed,
        timestamp: new Date().toISOString(),
      };

      const nextHistory = [...messages.filter((m) => !m.isError), userMessage];
      setMessages(nextHistory);
      void streamAnswer(document.id, nextHistory);
    },
    [document, isGenerating, isUploading, messages, streamAnswer]
  );

  const handleRetryLastQuestion = useCallback(() => {
    if (!document || isGenerating) return;
    const cleaned = messages.filter((m) => !m.isError);
    if (cleaned.length === 0 || cleaned[cleaned.length - 1].role !== 'user') return;
    setMessages(cleaned);
    void streamAnswer(document.id, cleaned);
  }, [document, isGenerating, messages, streamAnswer]);

  const handleTriggerGlobalUpload = () => {
    if (isUploading) return;
    globalFileInputRef.current?.click();
  };

  const handleGlobalFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void handleUploadFile(file);
    }
    e.target.value = '';
  };

  return (
    <div className="flex h-screen w-full overflow-hidden bg-slate-50 text-slate-900">
      {/* Hidden global file input for CTA buttons inside the main chat area */}
      <input
        ref={globalFileInputRef}
        type="file"
        accept=".pdf,application/pdf"
        onChange={handleGlobalFileChange}
        className="hidden"
        aria-label="근로기준법 PDF 업로드"
      />

      {/* Desktop Fixed Sidebar */}
      <div className="hidden lg:block lg:w-[316px] shrink-0 h-full">
        <Sidebar
          document={document}
          isUploading={isUploading}
          uploadingFileName={uploadingFileName}
          uploadError={uploadError}
          isGenerating={isGenerating}
          onUploadFile={handleUploadFile}
          onRemoveDocument={handleRemoveDocument}
          onDismissUploadError={() => setUploadError(null)}
          onSelectQuickQuestion={handleSendMessage}
        />
      </div>

      {/* Mobile Slide-Over Sidebar Drawer */}
      {mobileSidebarOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-[1px]"
            onClick={() => setMobileSidebarOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full w-[308px] max-w-[85vw] shadow-xl">
            <Sidebar
              document={document}
              isUploading={isUploading}
              uploadingFileName={uploadingFileName}
              uploadError={uploadError}
              isGenerating={isGenerating}
              onUploadFile={handleUploadFile}
              onRemoveDocument={handleRemoveDocument}
              onDismissUploadError={() => setUploadError(null)}
              onSelectQuickQuestion={handleSendMessage}
              onCloseMobile={() => setMobileSidebarOpen(false)}
            />
          </div>
        </div>
      )}

      {/* Main Workspace */}
      <div className="flex flex-1 flex-col min-w-0 h-full">
        {/* Top Bar Contract: Breadcrumb on left, 1 primary utility action on right */}
        <header className="flex h-16 items-center justify-between gap-6 border-b border-slate-200 bg-white px-5 sm:px-8 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              aria-label="문서 및 자주 묻는 질문 메뉴 열기"
              className="lg:hidden flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors shrink-0"
            >
              <Menu className="h-4 w-4" />
            </button>

            <nav
              aria-label="현재 위치"
              className="flex items-center gap-2 text-sm min-w-0 whitespace-nowrap"
            >
              <span className="hidden sm:inline text-slate-500 font-medium">
                총무팀 HR 헬프데스크
              </span>
              <span className="hidden sm:inline text-slate-300" aria-hidden="true">
                /
              </span>
              <span className="font-semibold text-navy-900 truncate">
                근로기준법 AI 상담
              </span>
            </nav>
          </div>

          <button
            type="button"
            onClick={handleResetConversation}
            disabled={messages.length === 0 && !isGenerating}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-navy-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>대화 초기화</span>
          </button>
        </header>

        {/* Chat Messages Viewport */}
        <ChatMessageList
          document={document}
          uploadError={uploadError}
          messages={messages}
          isGenerating={isGenerating}
          isWaitingFirstChunk={isWaitingFirstChunk}
          loadingStatusMessage={loadingStatusMessage}
          onTriggerUpload={handleTriggerGlobalUpload}
          onSelectQuickQuestion={handleSendMessage}
          onRetryLastQuestion={handleRetryLastQuestion}
        />

        {/* Chat Input Composer */}
        <ChatInput
          document={document}
          isUploading={isUploading}
          isGenerating={isGenerating}
          onSendMessage={handleSendMessage}
          onTriggerUpload={handleTriggerGlobalUpload}
        />
      </div>
    </div>
  );
}
