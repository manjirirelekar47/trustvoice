import { apiClient } from '../../shared';
import type {
  AcademyOverview,
  DrillSubmitResponse,
  DrillsListResponse,
  HubResponse,
  QuizRoundResponse,
  QuizSubmitResponse,
  RightsResponse,
} from './types';

function langParam(lang: string): string {
  const short = lang.split('-')[0].toLowerCase();
  return encodeURIComponent(short === 'hi' || short === 'mr' ? short : 'en');
}

export const academyApi = {
  getOverview: (lang: string) =>
    apiClient.get<AcademyOverview>(`/api/academy/overview?lang=${langParam(lang)}`),

  getDrills: (lang: string) =>
    apiClient.get<DrillsListResponse>(`/api/academy/drills?lang=${langParam(lang)}`),

  submitDrill: (
    drillId: string,
    payload: {
      action_id: string;
      time_to_verify_ms: number;
      flags_spotted: string[];
      difficulty: number;
      lang: string;
    },
  ) => apiClient.post<DrillSubmitResponse>(`/api/academy/drills/${drillId}/submit`, payload),

  getQuizRound: (lang: string, count = 5) =>
    apiClient.get<QuizRoundResponse>(
      `/api/academy/quiz/round?lang=${langParam(lang)}&count=${count}`,
    ),

  submitQuiz: (payload: {
    lang: string;
    answers: { question_id: string; selected_option: string }[];
  }) => apiClient.post<QuizSubmitResponse>('/api/academy/quiz/submit', payload),

  getHub: (lang: string) =>
    apiClient.get<HubResponse>(`/api/academy/hub?lang=${langParam(lang)}`),

  getRights: (lang: string) =>
    apiClient.get<RightsResponse>(`/api/academy/rights?lang=${langParam(lang)}`),

  resetProgress: async () => {
    const res = await fetch('/api/academy/reset', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Confirm-Reset': 'true',
      },
      body: JSON.stringify({ confirm: 'RESET_ACADEMY' }),
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as { status: string };
  },
};
