import { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Copy,
  FileUp,
  Loader2,
  RotateCw,
  Scale,
} from 'lucide-react';
import {
  QUICK_QUESTIONS,
  type ApiErrorInfo,
  type ChatMessage,
  type UploadedDocument,
} from '../types/chat';
import { formatFileSize, formatTime } from '../utils/format';

interface ChatMessageListProps {
  document: UploadedDocument | null;
  uploadError: ApiErrorInfo | null;
  messages: ChatMessage[];
  isGenerating: boolean;
  isWaitingFirstChunk: boolean;
  loadingStatusMessage: string;
  onTriggerUpload: () => void;
  onSelectQuickQuestion: (question: string) => void;
  onRetryLastQuestion: () => void;
}

export function ChatMessageList({
  document,
  uploadError,
  messages,
  isGenerating,
  isWaitingFirstChunk,
  loadingStatusMessage,
  onTriggerUpload,
  onSelectQuickQuestion,
  onRetryLastQuestion,
}: ChatMessageListProps) {
  const bottomRef = useRef<HTMLDivElement>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isWaitingFirstChunk]);

  const handleCopy = async (id: string, content: string) => {
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(content);
        copied = true;
      }
    } catch {
      copied = false;
    }

    if (!copied) {
      try {
        const textarea = window.document.createElement('textarea');
        textarea.value = content;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        window.document.body.appendChild(textarea);
        textarea.select();
        copied = window.document.execCommand('copy');
        window.document.body.removeChild(textarea);
      } catch {
        copied = false;
      }
    }

    if (copied) {
      setCopiedId(id);
      setTimeout(() => {
        setCopiedId((prev) => (prev === id ? null : prev));
      }, 2000);
    }
  };

  // Empty State 1: No PDF uploaded yet
  if (!document && messages.length === 0) {
    return (
      <div className="flex-1 overflow-y-auto hr-scroll">
        <div className="mx-auto flex min-h-full max-w-3xl flex-col justify-center px-5 py-10 sm:px-8">
          <div className="rounded-xl border border-slate-200 bg-white p-7 sm:p-9">
            <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-navy-900 text-white">
              <Scale className="h-5 w-5" aria-hidden="true" />
            </div>

            <h1 className="mt-5 text-xl sm:text-2xl font-bold tracking-tight text-navy-900 [text-wrap:balance]">
              먼저 근로기준법 PDF 파일을 업로드해 주세요
            </h1>
            <p className="mt-2.5 max-w-2xl text-sm sm:text-[15px] leading-relaxed text-slate-600">
              총무팀을 대신해 연차, 1년 미만 월차, 퇴직금, 연장근로 수당 등 근무 조건 질문에
              답변해 드립니다. 업로드된 근로기준법 PDF 문서만을 근거로 관련 조항과 단계별 계산
              과정을 정확하게 안내합니다.
            </p>

            <div className="mt-6">
              <button
                type="button"
                onClick={onTriggerUpload}
                className="inline-flex items-center gap-2 rounded-lg bg-navy-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-navy-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 transition-colors whitespace-nowrap"
              >
                <FileUp className="h-4 w-4" aria-hidden="true" />
                <span>{uploadError ? '다른 근로기준법 PDF 다시 업로드' : '근로기준법 PDF 업로드하기'}</span>
              </button>
            </div>

            {uploadError && (
              <div
                role="alert"
                className="mt-5 rounded-lg border border-red-200 bg-red-50/80 p-4 text-left"
              >
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="h-4 w-4 mt-0.5 text-red-600 shrink-0" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-red-900">
                      최근 업로드 분석 실패: {uploadError.message}
                    </p>
                    {(uploadError.statusCode || uploadError.errorCode) && (
                      <p className="mt-1 font-mono text-xs text-red-700 tabular-nums">
                        {[
                          uploadError.statusCode ? `HTTP ${uploadError.statusCode}` : null,
                          uploadError.errorCode ? `오류 코드: ${uploadError.errorCode}` : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    )}
                    {uploadError.details && (
                      <p className="mt-1.5 text-xs leading-relaxed text-red-800 break-words">
                        {uploadError.details}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            )}

            <div className="mt-8 pt-6 border-t border-slate-200 grid grid-cols-1 gap-5 sm:grid-cols-3">
              <div>
                <p className="text-xs font-semibold text-blue-700">01. 문서 업로드</p>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  좌측 사이드바 또는 위 버튼으로 최신 근로기준법 PDF를 등록합니다.
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold text-blue-700">02. 근거 조항 확인</p>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  핵심 결론과 함께 제60조, 제56조 등 정확한 법령 조항을 명시합니다.
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold text-blue-700">03. 추측 없는 안내</p>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  문서에 없는 사내 복지·취업규칙 문의는 총무팀 직접 문의를 안내합니다.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Empty State 2: PDF uploaded & analyzed, ready for first question
  if (document && messages.length === 0) {
    return (
      <div className="flex-1 overflow-y-auto hr-scroll">
        <div className="mx-auto flex min-h-full max-w-3xl flex-col justify-center px-5 py-10 sm:px-8">
          <div className="rounded-xl border border-slate-200 bg-white p-7 sm:p-9">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>문서 분석 완료 (질문 가능)</span>
            </div>

            <h1 className="mt-3 text-xl sm:text-2xl font-bold tracking-tight text-navy-900 [text-wrap:balance]">
              근로기준법에 대해 무엇이든 물어보세요
            </h1>

            <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 tabular-nums">
              <span className="font-medium text-slate-700">{document.fileName}</span>
              <span aria-hidden="true">·</span>
              <span>{formatFileSize(document.fileSize)}</span>
              <span aria-hidden="true">·</span>
              <span>{document.pageCount}페이지</span>
              <span aria-hidden="true">·</span>
              <span>{document.extractedCharCount.toLocaleString('ko-KR')}자 텍스트 추출 완료</span>
            </div>

            <div className="mt-7 pt-6 border-t border-slate-200">
              <p className="mb-3.5 text-xs font-semibold text-slate-500">
                직원 자주 묻는 질문 — 클릭하여 바로 물어보기
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {QUICK_QUESTIONS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    disabled={isGenerating}
                    onClick={() => onSelectQuickQuestion(item.question)}
                    className="group flex flex-col justify-between rounded-lg border border-slate-200 bg-slate-50/60 p-4 text-left transition-colors hover:border-blue-400 hover:bg-blue-50/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 disabled:opacity-50"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-blue-700">{item.category}</span>
                      <ArrowUpRight
                        className="h-4 w-4 text-slate-400 group-hover:text-blue-700 transition-colors shrink-0"
                        aria-hidden="true"
                      />
                    </div>
                    <p className="mt-2 text-sm font-semibold leading-snug text-slate-900">
                      {item.question}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Active Chat Conversation
  return (
    <div className="flex-1 overflow-y-auto hr-scroll">
      <div className="mx-auto max-w-3xl px-5 py-7 sm:px-8 space-y-6">
        {messages.map((message, idx) => {
          const isUser = message.role === 'user';
          const isLastMessage = idx === messages.length - 1;

          if (isUser) {
            return (
              <div key={message.id} className="flex flex-col items-end">
                <div className="max-w-[85%] sm:max-w-[78%] rounded-2xl rounded-tr-sm bg-navy-900 px-4.5 py-3 text-white">
                  <p className="text-[15px] leading-relaxed whitespace-pre-wrap break-words">
                    {message.content}
                  </p>
                </div>
                <span className="mt-1.5 text-[11px] text-slate-400 tabular-nums">
                  {formatTime(message.timestamp)}
                </span>
              </div>
            );
          }

          if (message.isError) {
            return (
              <div key={message.id} className="flex items-start gap-3">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-red-50 border border-red-200 text-red-600 shrink-0 mt-0.5">
                  <AlertCircle className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="flex-1 min-w-0 rounded-2xl rounded-tl-sm border border-red-200 bg-red-50/70 px-5 py-4">
                  <p className="text-sm font-semibold text-red-900">답변을 생성하지 못했습니다</p>
                  <p className="mt-1 text-sm leading-relaxed text-red-800">{message.content}</p>
                  {(message.errorInfo?.statusCode || message.errorInfo?.errorCode) && (
                    <p className="mt-1.5 font-mono text-xs text-red-700 tabular-nums">
                      {[
                        message.errorInfo.statusCode ? `HTTP ${message.errorInfo.statusCode}` : null,
                        message.errorInfo.errorCode ? message.errorInfo.errorCode : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                  {message.errorInfo?.details && (
                    <p className="mt-1 text-xs leading-relaxed text-red-800/90 break-words">
                      {message.errorInfo.details}
                    </p>
                  )}
                  {isLastMessage && !isGenerating && document && (
                    <button
                      type="button"
                      onClick={onRetryLastQuestion}
                      className="mt-3 inline-flex items-center gap-1.5 rounded-md border border-red-300 bg-white px-3 py-1.5 text-xs font-medium text-red-800 hover:bg-red-50 transition-colors"
                    >
                      <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>다시 시도</span>
                    </button>
                  )}
                </div>
              </div>
            );
          }

          return (
            <div key={message.id} className="flex items-start gap-3">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-navy-900 text-white shrink-0 mt-0.5">
                <Scale className="h-4 w-4" aria-hidden="true" />
              </div>

              <div className="flex-1 min-w-0">
                <div className="rounded-2xl rounded-tl-sm border border-slate-200 bg-white px-5 py-4">
                  <div className="mb-2.5 flex items-center gap-2 pb-2 border-b border-slate-100 text-xs text-slate-500">
                    <span className="font-semibold text-navy-900">총무팀 노무 AI</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{formatTime(message.timestamp)}</span>
                  </div>

                  <div className="hr-markdown">
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>{message.content}</ReactMarkdown>
                  </div>

                  {message.content.trim().length > 0 && !(isLastMessage && isGenerating) && (
                    <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-end">
                      <button
                        type="button"
                        onClick={() => handleCopy(message.id, message.content)}
                        className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                          copiedId === message.id
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            : 'border-slate-200 bg-slate-50/70 text-slate-600 hover:border-slate-300 hover:bg-slate-100 hover:text-navy-900'
                        }`}
                        aria-label="답변 내용 클립보드에 복사"
                      >
                        {copiedId === message.id ? (
                          <>
                            <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>복사 완료</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>답변 복사</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}

        {/* Loading Indicator while waiting for Gemini response */}
        {isWaitingFirstChunk && (
          <div className="flex items-start gap-3" role="status" aria-live="polite">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-navy-900 text-white shrink-0 mt-0.5">
              <Scale className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="flex items-center gap-3 rounded-2xl rounded-tl-sm border border-slate-200 bg-white px-5 py-4">
              <Loader2 className="h-4 w-4 text-blue-700 animate-spin shrink-0" aria-hidden="true" />
              <span className="text-sm font-medium text-slate-700">
                {loadingStatusMessage}
              </span>
            </div>
          </div>
        )}

        <div ref={bottomRef} className="h-2" />
      </div>
    </div>
  );
}
