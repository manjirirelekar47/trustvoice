import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { useElderMode } from '../../shared';
import {
  BookCompassIcon,
  GradCapIcon,
  PhoneShieldIcon,
  ShieldCheckIcon,
} from '../academy/AcademyIcons';
import { FamilyPhoneIllustration, PhoneWaveIcon, TapHandIcon } from './CallIllustrations';

export function HomePage() {
  const { t } = useTranslation('call');
  const { elderMode } = useElderMode();
  const navigate = useNavigate();

  const h1Cls = elderMode
    ? 'text-3xl font-extrabold leading-tight text-[#0C2D57]'
    : 'text-2xl sm:text-3xl font-extrabold leading-tight text-[#0C2D57]';
  const bodyCls = elderMode ? 'text-base leading-relaxed text-[#0C2D57]/85' : 'text-sm sm:text-base text-[#0C2D57]/80';

  const quickTiles = [
    {
      id: 'circle',
      label: t('home.tileCircle'),
      bg: 'bg-[#DFF7F4] text-[#007B72]',
      icon: (
        <svg viewBox="0 0 24 24" fill="none" className="h-6 w-6" aria-hidden="true">
          <path
            d="M16 19v-1.5a3.5 3.5 0 00-3.5-3.5h-5A3.5 3.5 0 004 17.5V19M10 10.5a3.5 3.5 0 100-7 3.5 3.5 0 000 7zm9.5 8.5v-1.3a3 3 0 00-2.2-2.9M15.5 3.8a3.5 3.5 0 010 6.8"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
          />
        </svg>
      ),
      action: () => navigate('/circle'),
    },
    {
      id: 'practice',
      label: t('home.tilePractice'),
      bg: 'bg-[#DFF7F4] text-[#0C2D57]',
      icon: <GradCapIcon className="h-6 w-6" />,
      action: () => navigate('/academy'),
    },
    {
      id: 'rights',
      label: t('home.tileRights'),
      bg: 'bg-[#DFF7F4] text-[#007B72]',
      icon: <BookCompassIcon className="h-6 w-6" />,
      action: () => navigate('/help'),
    },
    {
      id: 'call1930',
      label: t('home.tile1930'),
      bg: 'bg-amber-100 text-amber-800',
      icon: <PhoneShieldIcon className="h-6 w-6" />,
      action: () => navigate('/help#emergency-1930'),
    },
  ];

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      {/* Hero Card */}
      <section className="tv-card rounded-3xl border border-[#E5E7EB] bg-white p-5 sm:p-7 shadow-[0_8px_28px_-12px_rgba(12,45,87,0.12)]">
        <div className="flex flex-col items-center justify-between gap-4 sm:flex-row">
          <div className="space-y-2 text-center sm:text-left">
            <h1 className={h1Cls}>{t('home.headline')}</h1>
            <p className={bodyCls}>{t('home.subheadline')}</p>
          </div>
          <FamilyPhoneIllustration className="h-36 w-48 shrink-0" />
        </div>

        {/* Primary CTA: Check This Call */}
        <div className="mt-4 space-y-3">
          <button
            type="button"
            onClick={() => navigate('/live')}
            className={`group flex w-full items-center justify-between gap-4 rounded-2xl bg-[#00A99D] px-5 py-4 text-left text-white shadow-md transition hover:bg-[#009085] focus:outline-none focus:ring-2 focus:ring-[#0C2D57] ${
              elderMode ? 'min-h-[72px]' : 'min-h-[64px]'
            }`}
          >
            <div className="flex items-center gap-4">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/15">
                <PhoneWaveIcon className="h-7 w-7" />
              </span>
              <div>
                <div className={elderMode ? 'text-xl font-extrabold' : 'text-lg font-extrabold'}>
                  {t('home.checkCallTitle')}
                </div>
                <div className={elderMode ? 'text-base text-white/95' : 'text-xs sm:text-sm text-white/90'}>
                  {t('home.checkCallDesc')}
                </div>
              </div>
            </div>
            <span className="text-2xl font-bold transition group-hover:translate-x-1">›</span>
          </button>

          {/* Secondary CTA: Quick 4-Tap Check */}
          <button
            type="button"
            onClick={() => navigate('/quick-check')}
            className={`group flex w-full items-center justify-between gap-4 rounded-2xl border border-[#E5E7EB] bg-[#FFFDF8] px-5 py-4 text-left text-[#0C2D57] shadow-sm transition hover:border-[#00A99D] hover:bg-[#DFF7F4]/40 focus:outline-none focus:ring-2 focus:ring-[#00A99D] ${
              elderMode ? 'min-h-[68px]' : 'min-h-[60px]'
            }`}
          >
            <div className="flex items-center gap-4">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#DFF7F4] text-[#007B72]">
                <TapHandIcon className="h-7 w-7" />
              </span>
              <div>
                <div className={elderMode ? 'text-lg font-bold' : 'text-base font-bold'}>
                  {t('home.quickCheckTitle')}
                </div>
                <div className={elderMode ? 'text-base text-[#0C2D57]/80' : 'text-xs sm:text-sm text-[#0C2D57]/75'}>
                  {t('home.quickCheckDesc')}
                </div>
              </div>
            </div>
            <span className="text-2xl font-bold text-[#00A99D] transition group-hover:translate-x-1">›</span>
          </button>
        </div>
      </section>

      {/* 4 Quick Shortcut Tiles matching Image 1 */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {quickTiles.map((tile) => (
          <button
            key={tile.id}
            type="button"
            onClick={tile.action}
            className={`tv-card flex flex-col items-center justify-center gap-2 rounded-2xl border border-[#E5E7EB] bg-white p-4 text-center shadow-sm transition hover:-translate-y-0.5 hover:border-[#00A99D] hover:shadow-md ${
              elderMode ? 'min-h-[112px]' : 'min-h-[96px]'
            }`}
          >
            <span className={`flex h-11 w-11 items-center justify-center rounded-2xl ${tile.bg}`}>
              {tile.icon}
            </span>
            <span className={`font-bold text-[#0C2D57] ${elderMode ? 'text-base' : 'text-sm'}`}>
              {tile.label}
            </span>
          </button>
        ))}
      </section>

      {/* Light Teal Safety Reminder Strip */}
      <div className="flex items-center gap-3 rounded-2xl border border-[#00A99D]/25 bg-[#DFF7F4] px-4 py-3.5 text-[#0C2D57]">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-[#1E7A4B] shadow-sm">
          <ShieldCheckIcon className="h-5 w-5" />
        </span>
        <div className={elderMode ? 'text-base leading-relaxed' : 'text-sm'}>
          <span className="font-bold">{t('home.rememberPrefix')} </span>
          <span>{t('home.rememberText')} </span>
          <span className="font-medium text-[#0C2D57]/80">({t('home.audioPrivate')})</span>
        </div>
      </div>
    </div>
  );
}
