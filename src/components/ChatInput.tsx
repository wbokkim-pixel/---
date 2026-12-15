import React, { useEffect, useRef, useState } from 'react';
import { FileUp, Lock, SendHorizontal } from 'lucide-react';
import type { UploadedDocument } from '../types/chat';

interface ChatInputProps {
  document: UploadedDocument | null;
  isUploading: boolean;
  isGenerating: boolean;
  onSendMessage: (text: string) => void;
  onTriggerUpload: () => void;
}

export function ChatInput({
  document,
  isUploading,
  isGenerating,
  onSendMessage,
  onTriggerUpload,
}: ChatInputProps) {
  const [value, setValue] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
  }, [value]);

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = value.trim();
    if (!trimmed || !document || isUploading || isGenerating) return;
    onSendMessage(trimmed);
    setValue('');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Prevent duplicate submission while composing Korean characters (IME)
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  if (!document) {
    return (
      <div className="border-t border-slate-200 bg-white px-5 py-4 sm:px-8 shrink-0">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
          <div className="flex items-center gap-2.5 text-sm text-slate-600 min-w-0">
            <Lock className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
            <span className="truncate">
              {isUploading
                ? '근로기준법 PDF 문서를 분석하고 있습니다. 잠시만 기다려 주세요.'
                : '먼저 근로기준법 PDF 파일을 업로드해 주세요.'}
            </span>
          </div>
          {!isUploading && (
            <button
              type="button"
              onClick={onTriggerUpload}
              className="inline-flex items-center gap-1.5 rounded-lg bg-navy-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-navy-800 transition-colors whitespace-nowrap shrink-0"
            >
              <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
              <span>PDF 업로드</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  const canSend = value.trim().length > 0 && !isGenerating && !isUploading;

  return (
    <div className="border-t border-slate-200 bg-white px-5 py-4 sm:px-8 shrink-0">
      <form onSubmit={handleSubmit} className="mx-auto max-w-3xl">
        <div className="flex items-end gap-2.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-600/15 transition-colors">
          <textarea
            ref={textareaRef}
            rows={1}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={isGenerating || isUploading}
            placeholder="연차, 월차, 퇴직금, 연장근로 수당 등 궁금한 근무 조건을 입력해 주세요..."
            aria-label="근로기준법 질문 입력"
            className="flex-1 resize-none bg-transparent py-1.5 text-[15px] leading-relaxed text-slate-900 placeholder:text-slate-400 focus:outline-none disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={!canSend}
            aria-label="질문 전송"
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-navy-900 px-4 text-sm font-semibold text-white hover:bg-navy-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-1 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
          >
            <span>전송</span>
            <SendHorizontal className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <p className="mt-2 text-center text-[11px] text-slate-400">
          Enter로 전송 · Shift + Enter로 줄바꿈 · 답변은 업로드된 근로기준법 PDF 문서에 근거합니다.
        </p>
      </form>
    </div>
  );
}
