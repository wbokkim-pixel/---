import { useMemo, useState } from 'react';
import { AlertCircle, ArrowUpRight, Calendar, RotateCcw } from 'lucide-react';
import {
  calculateAnnualLeave,
  formatDateInputValue,
  formatDateKorean,
} from '../utils/annualLeave';

interface AnnualLeaveCalculatorProps {
  hasDocument: boolean;
  isGenerating: boolean;
  onAskAboutResult: (question: string) => void;
}

export function AnnualLeaveCalculator({
  hasDocument,
  isGenerating,
  onAskAboutResult,
}: AnnualLeaveCalculatorProps) {
  const [hireDate, setHireDate] = useState('');

  const today = useMemo(() => new Date(), []);
  const maxDateValue = useMemo(() => formatDateInputValue(today), [today]);
  const todayDisplay = useMemo(() => formatDateKorean(today), [today]);

  const { result, error } = useMemo(
    () => calculateAnnualLeave(hireDate, today),
    [hireDate, today]
  );

  const handleAskAi = () => {
    if (!result || !hasDocument || isGenerating) return;

    const tenureText = result.isUnderOneYear
      ? `만 ${result.totalCompletedMonths}개월 (${result.remainingDays}일 경과)`
      : `만 ${result.completedYears}년 ${result.remainingMonths}개월`;

    const prompt = `입사일이 ${result.hireDateStr}이고 오늘(${result.referenceDateStr}) 기준 근속기간이 ${tenureText}입니다. 업로드된 근로기준법 문서를 근거로 제 예상 연차 유급휴가 일수와 계산 근거를 자세히 확인해 주세요.`;
    onAskAboutResult(prompt);
  };

  return (
    <div className="space-y-5">
      {/* Input section */}
      <div>
        <div className="flex items-center justify-between gap-2 mb-2">
          <label
            htmlFor="hire-date-input"
            className="text-xs font-semibold text-slate-600"
          >
            입사일 입력
          </label>
          <span className="text-[11px] text-slate-400 tabular-nums">
            기준일 {todayDisplay}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <input
              id="hire-date-input"
              type="date"
              max={maxDateValue}
              value={hireDate}
              onChange={(e) => setHireDate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 transition-colors"
            />
          </div>
          {hireDate && (
            <button
              type="button"
              onClick={() => setHireDate('')}
              aria-label="입사일 초기화"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-50 hover:text-slate-800 transition-colors shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Validation error */}
      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800"
        >
          <AlertCircle className="h-4 w-4 mt-0.5 text-red-600 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {/* Empty prompt when no hire date selected */}
      {!hireDate && !error && (
        <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/70 px-4 py-6 text-center">
          <div className="mx-auto flex h-9 w-9 items-center justify-center rounded-lg bg-white border border-slate-200 text-navy-900">
            <Calendar className="h-4 w-4" aria-hidden="true" />
          </div>
          <p className="mt-3 text-sm font-semibold text-slate-800">
            입사일을 선택해 주세요
          </p>
          <p className="mt-1 text-xs leading-relaxed text-slate-500">
            오늘({todayDisplay}) 기준 근속연수와
            <br />
            근로기준법 제60조 예상 연차를 계산합니다.
          </p>
        </div>
      )}

      {/* Calculation Result */}
      {result && (
        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-4">
          {/* Primary metric grid */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-[11px] font-medium text-slate-500">오늘 기준 근속연수</p>
              <p className="mt-1 text-base font-bold text-navy-900 tabular-nums">
                {result.isUnderOneYear
                  ? `만 ${result.totalCompletedMonths}개월`
                  : `만 ${result.completedYears}년 ${result.remainingMonths}개월`}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                총 {result.totalDays.toLocaleString('ko-KR')}일 재직
              </p>
            </div>

            <div className="pl-3 border-l border-slate-200">
              <p className="text-[11px] font-medium text-slate-500">예상 연차 일수</p>
              <p className="mt-1 text-xl font-bold text-blue-700 tabular-nums">
                {result.totalLeaveDays}일
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                {result.isUnderOneYear
                  ? '1년 미만 월차 기준'
                  : `기본 ${result.baseDays}일 · 가산 ${result.additionalDays}일`}
              </p>
            </div>
          </div>

          {/* Calculation formula & basis */}
          <div className="pt-3 border-t border-slate-200 space-y-1.5">
            <p className="text-[11px] font-semibold text-navy-900">{result.legalBasis}</p>
            <p className="text-xs leading-relaxed text-slate-600 tabular-nums">
              {result.formulaSummary}
            </p>
          </div>

          {/* Ask AI button synced with uploaded PDF */}
          <div className="pt-1">
            <button
              type="button"
              disabled={!hasDocument || isGenerating}
              onClick={handleAskAi}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-navy-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-navy-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-1 disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
            >
              <span>이 조건으로 AI에게 확인하기</span>
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </button>
            {!hasDocument && (
              <p className="mt-1.5 text-center text-[11px] text-slate-400">
                문서 탭에서 PDF 업로드 후 바로 질문할 수 있습니다.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Quiet reference note */}
      <p className="text-[11px] leading-relaxed text-slate-500">
        입사일 기준 법정 연차(전년도 80% 이상 출근·월 개근 가정) 예상치입니다. 회계연도
        기준 운영 등 세부 적용은 사내 취업규칙에 따라 달라질 수 있습니다.
      </p>
    </div>
  );
}
