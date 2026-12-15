import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Calculator,
  CheckCircle2,
  FileText,
  Loader2,
  RefreshCw,
  Scale,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  QUICK_QUESTIONS,
  type ApiErrorInfo,
  type UploadedDocument,
} from '../types/chat';
import { formatFileSize, formatTime } from '../utils/format';
import { AnnualLeaveCalculator } from './AnnualLeaveCalculator';

interface SidebarProps {
  document: UploadedDocument | null;
  isUploading: boolean;
  uploadingFileName: string | null;
  uploadError: ApiErrorInfo | null;
  isGenerating: boolean;
  onUploadFile: (file: File) => void;
  onRemoveDocument: () => void;
  onDismissUploadError: () => void;
  onSelectQuickQuestion: (question: string) => void;
  onCloseMobile?: () => void;
}

type SidebarTab = 'document' | 'calculator';

export function Sidebar({
  document,
  isUploading,
  uploadingFileName,
  uploadError,
  isGenerating,
  onUploadFile,
  onRemoveDocument,
  onDismissUploadError,
  onSelectQuickQuestion,
  onCloseMobile,
}: SidebarProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [activeTab, setActiveTab] = useState<SidebarTab>('document');

  const handleTriggerFilePicker = () => {
    if (isUploading) return;
    fileInputRef.current?.click();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onUploadFile(file);
    }
    // Reset input so re-selecting the same file works cleanly
    e.target.value = '';
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isUploading) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (isUploading) return;
    const droppedFile = e.dataTransfer.files?.[0];
    if (droppedFile) {
      onUploadFile(droppedFile);
    }
  };

  const isDocumentVerified =
    Boolean(document) &&
    document?.status === 'ready' &&
    document.pageCount > 0 &&
    document.extractedCharCount > 0;

  const canAsk = isDocumentVerified && !isUploading && !isGenerating;

  return (
    <aside className="flex h-full w-full flex-col bg-white border-r border-slate-200 select-none">
      {/* Brand header */}
      <div className="flex h-16 items-center justify-between px-5 border-b border-slate-200 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-navy-900 text-white shrink-0">
            <Scale className="h-4 w-4" aria-hidden="true" />
          </div>
          <span className="text-[15px] font-bold tracking-tight text-navy-900 whitespace-nowrap truncate">
            사내 근로기준법 AI
          </span>
        </div>
        {onCloseMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="사이드바 닫기"
            className="lg:hidden flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Sidebar Tab Switcher */}
      <div className="px-5 pt-4 pb-1 shrink-0">
        <div
          role="tablist"
          aria-label="사이드바 기능 탭"
          className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'document'}
            onClick={() => setActiveTab('document')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'document'
                ? 'bg-white text-navy-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>문서 · 질문</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'calculator'}
            onClick={() => setActiveTab('calculator')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'calculator'
                ? 'bg-white text-navy-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Calculator className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>연차 계산기</span>
          </button>
        </div>
      </div>

      {/* Scrollable sidebar body */}
      <div className="flex-1 overflow-y-auto hr-scroll px-5 py-4 space-y-7">
        {/* Hidden file input shared by dropzone and replace button */}
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,application/pdf"
          onChange={handleFileChange}
          className="hidden"
          aria-label="근로기준법 PDF 파일 선택"
        />

        {activeTab === 'calculator' ? (
          <section aria-label="입사일 기준 연차 계산기">
            <AnnualLeaveCalculator
              hasDocument={Boolean(document) && !isUploading}
              isGenerating={isGenerating}
              onAskAboutResult={(question) => {
                onSelectQuickQuestion(question);
                onCloseMobile?.();
              }}
            />
          </section>
        ) : (
          <>

        {/* Section 1: PDF Document Management */}
        <section aria-labelledby="sidebar-doc-heading">
          <div className="mb-3 flex items-center justify-between">
            <h2
              id="sidebar-doc-heading"
              className="text-xs font-semibold text-slate-500 tracking-tight"
            >
              기준 법령 문서 (PDF)
            </h2>
            {isDocumentVerified && !isUploading && (
              <span className="text-xs font-medium text-emerald-700">질문 가능</span>
            )}
          </div>

          {isUploading ? (
            <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-4">
              <div className="flex items-start gap-3">
                <Loader2
                  className="h-4 w-4 mt-0.5 text-blue-700 animate-spin shrink-0"
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-navy-900">
                    PDF 텍스트를 추출하고 있습니다...
                  </p>
                  {uploadingFileName && (
                    <p className="mt-1 text-xs text-slate-600 truncate">
                      {uploadingFileName}
                    </p>
                  )}
                  <p className="mt-1.5 text-xs text-slate-500">
                    페이지별 본문을 파싱하고 분석 가능 여부를 검증 중입니다.
                  </p>
                </div>
              </div>
            </div>
          ) : isDocumentVerified && document ? (
            <div
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              className={`rounded-lg border p-4 transition-colors ${
                isDragging
                  ? 'border-blue-600 bg-blue-50/60'
                  : 'border-slate-200 bg-slate-50/70'
              }`}
            >
              <div className="flex items-start gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-navy-900/10 text-navy-900 shrink-0">
                  <FileText className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <p
                    className="text-sm font-semibold text-slate-900 break-all leading-snug"
                    title={document.fileName}
                  >
                    {document.fileName}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-500 tabular-nums">
                    <span>{formatFileSize(document.fileSize)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{document.pageCount}페이지</span>
                    <span aria-hidden="true">·</span>
                    <span>{document.extractedCharCount.toLocaleString('ko-KR')}자</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatTime(document.uploadedAt)}</span>
                  </div>
                </div>
              </div>

              <div className="mt-3.5 pt-3 border-t border-slate-200 flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>문서 분석 완료 (질문 가능)</span>
              </div>

              <div className="mt-3.5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleTriggerFilePicker}
                  disabled={isGenerating}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
                >
                  <RefreshCw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>파일 교체</span>
                </button>
                <button
                  type="button"
                  onClick={onRemoveDocument}
                  disabled={isGenerating}
                  className="inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:border-red-200 hover:bg-red-50 hover:text-red-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
                >
                  <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>삭제</span>
                </button>
              </div>
            </div>
          ) : (
            <div
              role="button"
              tabIndex={0}
              onClick={handleTriggerFilePicker}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  handleTriggerFilePicker();
                }
              }}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              className={`group cursor-pointer rounded-lg border border-dashed p-5 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 ${
                isDragging
                  ? 'border-blue-600 bg-blue-50/70'
                  : 'border-slate-300 bg-slate-50/60 hover:border-blue-600 hover:bg-blue-50/40'
              }`}
            >
              <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-lg bg-white border border-slate-200 text-navy-900 group-hover:border-blue-300 group-hover:text-blue-700 transition-colors">
                <Upload className="h-4 w-4" aria-hidden="true" />
              </div>
              <p className="mt-3 text-sm font-semibold text-slate-900">
                근로기준법 PDF 업로드
              </p>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">
                파일을 여기에 끌어다 놓거나
                <br />
                클릭하여 선택하세요 (최대 30MB)
              </p>
            </div>
          )}

          {uploadError && (
            <div
              role="alert"
              className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3.5 text-xs text-red-900"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="h-4 w-4 mt-0.5 text-red-600 shrink-0" aria-hidden="true" />
                <div className="flex-1 min-w-0">
                  <p className="font-semibold leading-snug text-red-900">
                    {uploadError.message}
                  </p>
                  {(uploadError.statusCode || uploadError.errorCode) && (
                    <p className="mt-1 font-mono text-[11px] text-red-700 tabular-nums">
                      {[
                        uploadError.statusCode ? `HTTP ${uploadError.statusCode}` : null,
                        uploadError.errorCode ? uploadError.errorCode : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                  {uploadError.details && (
                    <p className="mt-1.5 leading-relaxed text-red-800/90 break-words">
                      {uploadError.details}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={onDismissUploadError}
                  aria-label="오류 메시지 닫기"
                  className="text-red-500 hover:text-red-800 transition-colors shrink-0"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Divider */}
        <div className="border-t border-slate-200" />

        {/* Section 2: Frequently Asked Employee Questions */}
        <section aria-labelledby="sidebar-faq-heading">
          <div className="mb-3">
            <h2
              id="sidebar-faq-heading"
              className="text-xs font-semibold text-slate-500 tracking-tight"
            >
              직원 자주 묻는 질문
            </h2>
            {!document && (
              <p className="mt-1 text-xs text-slate-400">
                PDF 업로드 후 클릭하면 즉시 질문됩니다.
              </p>
            )}
          </div>

          <div className="space-y-2">
            {QUICK_QUESTIONS.map((item) => (
              <button
                key={item.id}
                type="button"
                disabled={!canAsk}
                onClick={() => {
                  onSelectQuickQuestion(item.question);
                  onCloseMobile?.();
                }}
                className="group w-full text-left rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 transition-colors hover:border-blue-300 hover:bg-blue-50/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400 disabled:hover:border-slate-200"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-blue-700 group-disabled:text-slate-400">
                    {item.category}
                  </span>
                  <ArrowUpRight
                    className="h-3.5 w-3.5 text-slate-400 group-hover:text-blue-700 group-disabled:opacity-40 transition-colors shrink-0"
                    aria-hidden="true"
                  />
                </div>
                <p className="mt-1 text-[13px] font-medium leading-snug text-slate-800 group-disabled:text-slate-400">
                  {item.question}
                </p>
              </button>
            ))}
          </div>
        </section>
          </>
        )}
      </div>

      {/* Quiet HR Disclaimer Footer */}
      <div className="border-t border-slate-200 bg-slate-50/70 px-5 py-3.5 shrink-0">
        <p className="text-[11px] leading-relaxed text-slate-500">
          업로드된 근로기준법 PDF 문서 내용만을 근거로 답변합니다. 식대·복지포인트 등 사내
          고유 규정은 총무팀에 직접 문의해 주세요.
        </p>
      </div>
    </aside>
  );
}
