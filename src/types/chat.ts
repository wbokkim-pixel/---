export interface UploadedDocument {
  id: string;
  fileName: string;
  fileSize: number;
  pageCount: number;
  extractedCharCount: number;
  uploadedAt: string;
  status: 'ready';
}

export interface ApiErrorInfo {
  message: string;
  errorCode?: string;
  statusCode?: number;
  details?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  isError?: boolean;
  errorInfo?: ApiErrorInfo;
}

export interface QuickQuestion {
  id: string;
  category: string;
  question: string;
}

export const QUICK_QUESTIONS: QuickQuestion[] = [
  {
    id: 'annual-leave-3yr',
    category: '연차 유급휴가',
    question: '저 3년차인데 연차 며칠이에요?',
  },
  {
    id: 'new-hire-monthly-leave',
    category: '1년 미만 연차',
    question: '1년 미만 신입사원 월차는 언제 생겨요?',
  },
  {
    id: 'severance-pay',
    category: '퇴직급여 기준',
    question: '퇴직금 지급 기준과 계산 방법이 궁금해요.',
  },
  {
    id: 'overtime-allowance',
    category: '연장근로 수당',
    question: '야근(연장근로) 수당 가산 기준이 뭐예요?',
  },
];
