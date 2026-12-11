import { useMemo } from 'react';
import { Link, NavLink, Route, Routes } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useElderMode, type FeatureRoute, type LangCode } from '../shared';
import {
  GradCapIcon,
  HomeIcon,
  ScaleLawIcon,
} from '../features/academy/AcademyIcons';
import trustVoiceLogo from './trustvoice-logo.jpg';

const routeModules = import.meta.glob<{ routes?: FeatureRoute[] }>(
  '../features/*/routes.tsx',
  { eager: true },
);

const LANGUAGES: { code: LangCode; label: string }[] = [
  { code: 'en', label: 'EN' },
  { code: 'hi', label: 'हि' },
  { code: 'mr', label: 'म' },
];

export default function App() {
  const { t, i18n } = useTranslation('call');
  const { elderMode, toggleElderMode } = useElderMode();

  const discoveredRoutes = useMemo(() => {
    const collected: FeatureRoute[] = [];
    for (const mod of Object.values(routeModules)) {
      if (Array.isArray(mod.routes)) {
        collected.push(...mod.routes);
      }
    }
    return collected.sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
  }, []);

  const currentLang = (i18n.language || 'en').split('-')[0];

  const desktopNav = [
    { path: '/', label: t('navHome') },
    { path: '/live', label: t('navLive') },
    { path: '/verify', label: t('navVerify') },
    { path: '/circle', label: t('navCircle') },
    { path: '/academy', label: t('navPractice') },
    { path: '/help', label: t('navHelp') },
    { path: '/lab', label: t('navLab') },
  ];

  const mobileNav = [
    {
      path: '/',
      label: t('navHome'),
      icon: <HomeIcon className="h-5 w-5" />,
    },
    {
      path: '/circle',
      label: t('navCircle'),
      icon: (
        <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5" aria-hidden="true">
          <path
            d="M16 19v-1.5a3.5 3.5 0 00-3.5-3.5h-5A3.5 3.5 0 004 17.5V19M10 10.5a3.5 3.5 0 100-7 3.5 3.5 0 000 7zm9.5 8.5v-1.3a3 3 0 00-2.2-2.9M15.5 3.8a3.5 3.5 0 010 6.8"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
          />
        </svg>
      ),
    },
    {
      path: '/academy',
      label: t('navPractice'),
      icon: <GradCapIcon className="h-5 w-5" />,
    },
    {
      path: '/help',
      label: t('navHelp'),
      icon: <ScaleLawIcon className="h-5 w-5" />,
    },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-[#FFF7EC] text-[#0C2D57] pb-20 md:pb-6">
      <header className="sticky top-0 z-30 border-b border-[#E5E7EB] bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-2.5">
          <div className="flex items-center gap-4">
            <Link
              to="/"
              className="flex shrink-0 items-center rounded-xl bg-white py-0.5 focus:outline-none focus:ring-2 focus:ring-[#00A99D]"
              aria-label="TrustVoice Home"
            >
              <img
                src={trustVoiceLogo}
                alt="TrustVoice — Detect, Prevent, Stay Safe"
                className="h-9 w-auto object-contain sm:h-10"
              />
            </Link>

            <nav className="hidden items-center gap-1 md:flex" aria-label="Primary">
              {desktopNav.map((item) => (
                <NavLink
                  key={item.path}
                  to={item.path}
                  end={item.path === '/'}
                  className={({ isActive }) =>
                    `rounded-xl px-3 py-1.5 font-bold transition ${
                      isActive
                        ? 'bg-[#DFF7F4] text-[#007B72]'
                        : 'text-[#0C2D57]/80 hover:bg-[#FFF7EC] hover:text-[#0C2D57]'
                    } ${elderMode ? 'text-base' : 'text-sm'}`
                  }
                >
                  {item.label}
                </NavLink>
              ))}
            </nav>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* EN | हि | म Language Selector */}
            <div
              className="flex rounded-xl border border-[#E5E7EB] bg-[#FFF7EC] p-0.5"
              role="group"
              aria-label="Language"
            >
              {LANGUAGES.map((lang) => (
                <button
                  key={lang.code}
                  type="button"
                  onClick={() => void i18n.changeLanguage(lang.code)}
                  className={`rounded-lg px-2.5 py-1 font-bold transition ${
                    currentLang === lang.code
                      ? 'bg-[#00A99D] text-white shadow-sm'
                      : 'text-[#0C2D57] hover:bg-white'
                  } ${elderMode ? 'text-base min-h-[42px]' : 'text-xs'}`}
                >
                  {lang.label}
                </button>
              ))}
            </div>

            {/* Elder Mode Switch */}
            <button
              type="button"
              role="switch"
              aria-checked={elderMode}
              onClick={toggleElderMode}
              className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 font-bold transition ${
                elderMode
                  ? 'border-[#00A99D] bg-[#DFF7F4] text-[#0C2D57]'
                  : 'border-[#E5E7EB] bg-white text-[#0C2D57]'
              } ${elderMode ? 'text-base min-h-[48px]' : 'text-xs sm:text-sm'}`}
            >
              <span>{t('elderModeLabel')}</span>
              <span
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition ${
                  elderMode ? 'bg-[#00A99D]' : 'bg-[#D1D5DB]'
                }`}
                aria-hidden="true"
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition ${
                    elderMode ? 'translate-x-4' : 'translate-x-0.5'
                  }`}
                />
              </span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-5 sm:py-6">
        <Routes>
          {discoveredRoutes.map((route) => (
            <Route key={route.path} path={route.path} element={route.element} />
          ))}
        </Routes>
      </main>

      {/* Mobile-first Bottom Navigation Bar matching reference screens */}
      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 inset-x-0 z-30 border-t border-[#E5E7EB] bg-white/95 backdrop-blur md:hidden"
      >
        <div className="mx-auto grid max-w-lg grid-cols-4 gap-1 px-2 py-1.5">
          {mobileNav.map((item) => (
            <NavLink
              key={item.path}
              to={item.path}
              end={item.path === '/'}
              className={({ isActive }) =>
                `flex flex-col items-center justify-center gap-0.5 rounded-2xl py-1.5 font-bold transition ${
                  isActive
                    ? 'bg-[#DFF7F4] text-[#007B72]'
                    : 'text-[#0C2D57]/75 hover:bg-[#FFF7EC]'
                } ${elderMode ? 'text-sm min-h-[56px]' : 'text-xs min-h-[50px]'}`
              }
            >
              {item.icon}
              <span>{item.label}</span>
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}
