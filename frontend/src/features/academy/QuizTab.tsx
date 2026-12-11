import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, Card, useElderMode } from '../../shared';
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
  const tealBtn = `inline-flex items-center justify-center rounded-xl bg-gradient-to-r from-teal-700 to-teal-500 px-5 py-2.5 font-semibold text-white shadow-sm transition hover:from-teal-800 hover:to-teal-600 disabled:opacity-50 ${
    elderMode ? 'text-base min-h-[48px]' : 'text-sm'
  }`;
  const secBtn = `inline-flex items-center justify-center rounded-xl border border-teal-200 bg-white px-4 py-2.5 font-semibold text-teal-900 transition hover:bg-teal-50 ${
    elderMode ? 'text-base min-h-[48px]' : 'text-sm'
  }`;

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
      <Card className="flex flex-wrap items-center justify-between gap-3 border-teal-200/80 bg-gradient-to-r from-teal-50/70 to-white">
        <div>
          <h2 className={h2Cls}>{t('quiz.heading')}</h2>
          <p className={metaCls}>{t('quiz.bankInfo', { total: round.total_bank_size })}</p>
        </div>
        <button type="button" className={secBtn} onClick={() => void loadRound()}>
          {t('quiz.startNewRound')}
        </button>
      </Card>

      {result ? (
        <Card className="space-y-2 border-teal-300 bg-teal-50">
          <div className="text-xl font-bold text-teal-950">
            {t('quiz.scoreSummary', {
              correct: result.correct_count,
              total: result.total_count,
              pct: result.score_pct,
            })}
          </div>
          {result.missed_cues.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {result.missed_cues.map((cue) => (
                <Badge
                  key={cue}
                  className={`border border-amber-300 bg-amber-100 text-amber-900 ${
                    elderMode ? 'text-base' : ''
                  }`}
                >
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
                      ? 'border border-emerald-300 bg-emerald-100 text-emerald-900'
                      : 'border border-red-300 bg-red-100 text-red-900'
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
                  ? 'border-teal-600 bg-teal-50'
                  : 'border-slate-200 bg-white hover:border-teal-200 hover:bg-teal-50/30';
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
                      <span className={`font-bold uppercase text-teal-700 ${elderMode ? 'text-base' : 'text-sm'}`}>
                        {opt.id}.
                      </span>
                      <span className={bodyCls}>{opt.text}</span>
                    </div>
                  </button>
                );
              })}
            </div>

            {qRes ? (
              <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <p className={bodyCls}>{qRes.explanation}</p>
                <div className="flex flex-wrap gap-1.5">
                  {qRes.cues.map((cue) => (
                    <Badge key={cue} className={`bg-teal-100 text-teal-900 ${elderMode ? 'text-base' : ''}`}>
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
          <button
            type="button"
            className={tealBtn}
            disabled={submitting}
            onClick={() => void handleSubmit()}
          >
            {t('quiz.submitQuiz')}
          </button>
        </div>
      ) : null}
    </div>
  );
}
