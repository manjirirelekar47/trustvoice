import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, Button, Card, useElderMode } from '../../shared';
import { academyApi } from './api';
import type { QuizRoundResponse, QuizSubmitResponse } from './types';

interface QuizTabProps {
  onCompleted: () => void;
}

export function QuizTab({ onCompleted }: QuizTabProps) {
  const { t, i18n } = useTranslation('academy');
  const { elderMode } = useElderMode();

  const [round, setRound] = useState<QuizRoundResponse | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [result, setResult] = useState<QuizSubmitResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadRound = async () => {
    setLoading(true);
    setErrorMsg(null);
    setResult(null);
    setAnswers({});
    try {
      const data = await academyApi.getQuizRound(i18n.language, 5);
      setRound(data);
    } catch {
      setErrorMsg(t('common.error'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadRound();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i18n.language]);

  const handleSubmit = async () => {
    if (!round) return;
    const missing = round.questions.some((q) => !answers[q.id]);
    if (missing) {
      setErrorMsg(t('quiz.answerAllPrompt'));
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await academyApi.submitQuiz({
        lang: i18n.language,
        answers: round.questions.map((q) => ({
          question_id: q.id,
          selected_option: answers[q.id],
        })),
      });
      setResult(res);
      onCompleted();
    } catch {
      setErrorMsg(t('common.error'));
    } finally {
      setSubmitting(false);
    }
  };

  const h2Cls = elderMode ? 'text-2xl font-bold text-slate-950' : 'text-xl font-bold text-slate-900';
  const bodyCls = elderMode ? 'text-base leading-relaxed text-slate-900' : 'text-sm leading-relaxed text-slate-800';
  const metaCls = elderMode ? 'text-base text-slate-700' : 'text-xs text-slate-500';

  if (loading) {
    return <Card className={bodyCls}>{t('common.loading')}</Card>;
  }

  if (!round) {
    return <Card className="text-red-700">{errorMsg ?? t('common.error')}</Card>;
  }

  const resultMap = result
    ? Object.fromEntries(result.results.map((r) => [r.question_id, r]))
    : {};

  return (
    <div className="space-y-4">
      <Card className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className={h2Cls}>{t('quiz.heading')}</h2>
          <p className={metaCls}>{t('quiz.bankInfo', { total: round.total_bank_size })}</p>
        </div>
        <Button variant="secondary" onClick={() => void loadRound()}>
          {t('quiz.startNewRound')}
        </Button>
      </Card>

      {result ? (
        <Card className="border-indigo-300 bg-indigo-50 space-y-2">
          <div className={elderMode ? 'text-2xl font-bold text-indigo-950' : 'text-xl font-bold text-indigo-950'}>
            {t('quiz.scoreSummary', {
              correct: result.correct_count,
              total: result.total_count,
              pct: result.score_pct,
            })}
          </div>
          {result.missed_cues.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {result.missed_cues.map((cue) => (
                <Badge key={cue} className={`bg-amber-100 text-amber-900 border border-amber-300 ${elderMode ? 'text-base' : ''}`}>
                  {cue}
                </Badge>
              ))}
            </div>
          ) : null}
        </Card>
      ) : null}

      {round.questions.map((q, idx) => {
        const qRes = resultMap[q.id];
        return (
          <Card key={q.id} className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className={metaCls}>
                {t('quiz.questionProgress', { current: idx + 1, total: round.questions.length })}
              </span>
              {qRes ? (
                <Badge
                  className={`${
                    qRes.is_correct
                      ? 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                      : 'bg-red-100 text-red-900 border border-red-300'
                  } ${elderMode ? 'text-base' : ''}`}
                >
                  {qRes.is_correct ? t('quiz.correct') : t('quiz.incorrect')}
                </Badge>
              ) : null}
            </div>

            <p className={`font-semibold text-slate-950 ${elderMode ? 'text-lg leading-relaxed' : 'text-base'}`}>
              {q.prompt}
            </p>

            <div className="space-y-2">
              {q.options.map((opt) => {
                const selected = answers[q.id] === opt.id;
                const isCorrectOpt = qRes && qRes.correct_option === opt.id;
                const isWrongSelected = qRes && selected && !qRes.is_correct;

                let borderStyle = selected
                  ? 'border-indigo-600 bg-indigo-50'
                  : 'border-slate-200 bg-white hover:bg-slate-50';
                if (isCorrectOpt) {
                  borderStyle = 'border-emerald-500 bg-emerald-50';
                } else if (isWrongSelected) {
                  borderStyle = 'border-red-500 bg-red-50';
                }

                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={Boolean(result)}
                    onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: opt.id }))}
                    className={`w-full rounded-xl border p-3.5 text-left transition ${borderStyle} ${
                      elderMode ? 'min-h-[52px]' : ''
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <span className={`font-bold uppercase text-indigo-700 ${elderMode ? 'text-base' : 'text-sm'}`}>
                        {opt.id}.
                      </span>
                      <span className={bodyCls}>{opt.text}</span>
                    </div>
                  </button>
                );
              })}
            </div>

            {qRes ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
                <p className={bodyCls}>{qRes.explanation}</p>
                <div className="flex flex-wrap gap-1.5">
                  {qRes.cues.map((cue) => (
                    <Badge key={cue} className={`bg-slate-200 text-slate-800 ${elderMode ? 'text-base' : ''}`}>
                      {cue}
                    </Badge>
                  ))}
                </div>
              </div>
            ) : null}
          </Card>
        );
      })}

      {errorMsg ? (
        <div className={`rounded-xl border border-red-300 bg-red-50 p-3 font-medium text-red-900 ${bodyCls}`}>
          {errorMsg}
        </div>
      ) : null}

      {!result ? (
        <div className="flex justify-end">
          <Button variant="primary" disabled={submitting} onClick={() => void handleSubmit()}>
            {t('quiz.submitQuiz')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
