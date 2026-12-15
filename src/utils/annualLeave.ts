export interface AnnualLeaveCalculation {
  hireDateStr: string;
  referenceDateStr: string;
  totalDays: number;
  completedYears: number;
  remainingMonths: number;
  remainingDays: number;
  totalCompletedMonths: number;
  isUnderOneYear: boolean;
  baseDays: number;
  additionalDays: number;
  totalLeaveDays: number;
  isCappedAtMax: boolean;
  legalBasis: string;
  formulaSummary: string;
}

function toLocalMidnight(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function formatDateKorean(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}.${m}.${d}`;
}

export function formatDateInputValue(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addMonthsClamped(base: Date, monthsToAdd: number): Date {
  const targetYear = base.getFullYear() + Math.floor((base.getMonth() + monthsToAdd) / 12);
  const targetMonth = (base.getMonth() + monthsToAdd) % 12;
  const lastDayOfTargetMonth = new Date(targetYear, targetMonth + 1, 0).getDate();
  const day = Math.min(base.getDate(), lastDayOfTargetMonth);
  return new Date(targetYear, targetMonth, day);
}

/**
 * Calculates tenure and estimated statutory annual leave days as of `referenceDate`
 * based on Article 60 of the Korean Labor Standards Act (근로기준법 제60조).
 */
export function calculateAnnualLeave(
  hireDateInput: string,
  referenceDate: Date = new Date()
): { result: AnnualLeaveCalculation | null; error: string | null } {
  if (!hireDateInput) {
    return { result: null, error: null };
  }

  const parts = hireDateInput.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) {
    return { result: null, error: '올바른 입사일 형식을 입력해 주세요.' };
  }

  const hireDate = new Date(parts[0], parts[1] - 1, parts[2]);
  const today = toLocalMidnight(referenceDate);

  if (
    hireDate.getFullYear() !== parts[0] ||
    hireDate.getMonth() !== parts[1] - 1 ||
    hireDate.getDate() !== parts[2]
  ) {
    return { result: null, error: '존재하지 않는 날짜입니다.' };
  }

  if (hireDate.getTime() > today.getTime()) {
    return {
      result: null,
      error: '입사일은 오늘 날짜 이전으로 입력해 주세요.',
    };
  }

  const msPerDay = 1000 * 60 * 60 * 24;
  const totalDays = Math.floor((today.getTime() - hireDate.getTime()) / msPerDay);

  // Count completed full calendar months from hireDate to today
  let totalCompletedMonths =
    (today.getFullYear() - hireDate.getFullYear()) * 12 +
    (today.getMonth() - hireDate.getMonth());

  if (addMonthsClamped(hireDate, totalCompletedMonths).getTime() > today.getTime()) {
    totalCompletedMonths -= 1;
  }
  totalCompletedMonths = Math.max(0, totalCompletedMonths);

  const completedYears = Math.floor(totalCompletedMonths / 12);
  const remainingMonths = totalCompletedMonths % 12;

  const anchorAfterMonths = addMonthsClamped(hireDate, totalCompletedMonths);
  const remainingDays = Math.max(
    0,
    Math.floor((today.getTime() - anchorAfterMonths.getTime()) / msPerDay)
  );

  const isUnderOneYear = completedYears < 1;

  if (isUnderOneYear) {
    const monthlyDays = Math.min(totalCompletedMonths, 11);
    return {
      error: null,
      result: {
        hireDateStr: formatDateKorean(hireDate),
        referenceDateStr: formatDateKorean(today),
        totalDays,
        completedYears,
        remainingMonths,
        remainingDays,
        totalCompletedMonths,
        isUnderOneYear: true,
        baseDays: monthlyDays,
        additionalDays: 0,
        totalLeaveDays: monthlyDays,
        isCappedAtMax: false,
        legalBasis: '근로기준법 제60조 제2항 (1년 미만 근로자)',
        formulaSummary:
          monthlyDays === 0
            ? '입사 후 만 1개월 개근 시 첫 1일이 발생합니다.'
            : `만 ${totalCompletedMonths}개월 개근 가정 · 월 1일 × ${monthlyDays}개월 = ${monthlyDays}일 (최대 11일)`,
      },
    };
  }

  const baseDays = 15;
  const rawAdditionalDays = Math.floor((completedYears - 1) / 2);
  const uncappedTotal = baseDays + rawAdditionalDays;
  const totalLeaveDays = Math.min(uncappedTotal, 25);
  const isCappedAtMax = uncappedTotal > 25;
  const effectiveAdditionalDays = totalLeaveDays - baseDays;

  const formulaSummary =
    effectiveAdditionalDays === 0
      ? `기본 ${baseDays}일 (만 3년 이상부터 매 2년마다 1일 가산)`
      : isCappedAtMax
        ? `기본 ${baseDays}일 + 가산 ${rawAdditionalDays}일 → 법정 상한 25일 적용`
        : `기본 ${baseDays}일 + 가산 ${effectiveAdditionalDays}일 (최초 1년 초과 매 2년마다 1일) = ${totalLeaveDays}일`;

  return {
    error: null,
    result: {
      hireDateStr: formatDateKorean(hireDate),
      referenceDateStr: formatDateKorean(today),
      totalDays,
      completedYears,
      remainingMonths,
      remainingDays,
      totalCompletedMonths,
      isUnderOneYear: false,
      baseDays,
      additionalDays: effectiveAdditionalDays,
      totalLeaveDays,
      isCappedAtMax,
      legalBasis:
        effectiveAdditionalDays > 0
          ? '근로기준법 제60조 제1항 · 제4항'
          : '근로기준법 제60조 제1항',
      formulaSummary,
    },
  };
}
