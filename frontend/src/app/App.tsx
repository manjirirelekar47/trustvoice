import React, { useMemo } from 'react';
import { Link, NavLink, Route, Routes } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Card, useElderMode, type FeatureRoute, type LangCode } from '../shared';
import { CircleIcon, HelpIcon, HomeIcon, LabIcon, PhoneIcon, PracticeIcon } from './icons';

const routeModules = import.meta.glob<{ routes?: FeatureRoute[] }>(
  '../features/*/routes.tsx',
  { eager: true },
);

const LANGUAGES: { code: LangCode; label: string; aria: string }[] = [
  { code: 'en', label: 'EN', aria: 'English' },
  { code: 'hi', label: 'हि', aria: 'Hindi' },
  { code: 'mr', label: 'म', aria: 'Marathi' },
];

type ShellCopy = {
  tagline: string;
  elderMode: string;
  home: string;
  circleDesktop: string;
  circleMobile: string;
  practiceDesktop: string;
  practiceMobile: string;
  helpDesktop: string;
  helpMobile: string;
  lab: string;
  circleFallbackTitle: string;
  circleFallbackBody: string;
  helpFallbackTitle: string;
  helpFallbackBody: string;
  helplineCta: string;
  openLab: string;
};

const SHELL_COPY: Record<LangCode, ShellCopy> = {
  en: {
    tagline: 'Verify the person, not just the voice',
    elderMode: 'Elder Mode',
    home: 'Home',
    circleDesktop: 'Family Circle',
    circleMobile: 'Circle',
    practiceDesktop: 'Learn & Practice',
    practiceMobile: 'Practice',
    helpDesktop: 'Help & Report',
    helpMobile: 'Help',
    lab: 'Lab',
    circleFallbackTitle: 'Your Trusted Circle',
    circleFallbackBody:
      'Family members linked on Telegram or the local simulator appear here to confirm suspicious calls.',
    helpFallbackTitle: 'Help & 1930 Cyber Helpline',
    helpFallbackBody:
      'If someone pressured you for an OTP, money transfer, or cash handover, pause immediately and call 1930.',
    helplineCta: 'Call 1930 Cyber Helpline',
    openLab: 'Open Engine Lab',
  },
  hi: {
    tagline: 'केवल आवाज़ नहीं, व्यक्ति की पहचान जांचें',
    elderMode: 'बड़ा टेक्स्ट',
    home: 'होम',
    circleDesktop: 'परिवार सर्कल',
    circleMobile: 'सर्कल',
    practiceDesktop: 'सीखें और अभ्यास',
    practiceMobile: 'अभ्यास',
    helpDesktop: 'मदद और रिपोर्ट',
    helpMobile: 'मदद',
    lab: 'लैब',
    circleFallbackTitle: 'आपका विश्वसनीय परिवार सर्कल',
    circleFallbackBody:
      'संदिग्ध कॉल की पुष्टि के लिए Telegram या लोकल सिम्युलेटर से जुड़े परिवार के सदस्य यहाँ दिखेंगे।',
    helpFallbackTitle: 'मदद और 1930 साइबर हेल्पलाइन',
    helpFallbackBody:
      'यदि किसी ने OTP, पैसे या नकद के लिए दबाव डाला है, तो तुरंत रुकें और 1930 पर कॉल करें।',
    helplineCta: '1930 साइबर हेल्पलाइन पर कॉल करें',
    openLab: 'इंजन लैब खोलें',
  },
  mr: {
    tagline: 'फक्त आवाज नाही, व्यक्तीची खात्री करा',
    elderMode: 'मोठा मजकूर',
    home: 'होम',
    circleDesktop: 'कुटुंब सर्कल',
    circleMobile: 'सर्कल',
    practiceDesktop: 'शिका व सराव',
    practiceMobile: 'सराव',
    helpDesktop: 'मदत व तक्रार',
    helpMobile: 'मदत',
    lab: 'लॅब',
    circleFallbackTitle: 'तुमचे विश्वासू कुटुंब सर्कल',
    circleFallbackBody:
      'संशयित कॉलची खात्री करण्यासाठी Telegram किंवा लोकल सिम्युलेटरद्वारे जोडलेले कुटुंबीय येथे दिसतील.',
    helpFallbackTitle: 'मदत आणि 1930 सायबर हेल्पलाइन',
    helpFallbackBody:
      'कोणीही OTP, पैसे किंवा रोख रकमेसाठी घाई करत असल्यास ताबडतोब थांबा आणि 1930 वर कॉल करा.',
    helplineCta: '1930 सायबर हेल्पलाइनवर कॉल करा',
    openLab: 'इंजिन लॅब उघडा',
  },
};

function resolveFirstPath(routes: FeatureRoute[], candidates: string[], fallback: string): string {
  const registered = new Set(routes.map((r) => r.path));
  for (const candidate of candidates) {
    if (registered.has(candidate)) {
      return candidate;
    }
  }
  return fallback;
}

function FamilyCircleFallback({ copy }: { copy: ShellCopy }) {
  return (
    <Card className="space-y-3 border-[#E7DEC8] bg-white shadow-sm">
      <h1 className="text-2xl font-extrabold text-tv-navy">{copy.circleFallbackTitle}</h1>
      <p className="text-slate-700">{copy.circleFallbackBody}</p>
    </Card>
  );
}

function HelpReportFallback({ copy }: { copy: ShellCopy }) {
  return (
    <div className="space-y-4">
      <Card className="space-y-4 border-[#E7DEC8] bg-white shadow-sm">
        <h1 className="text-2xl font-extrabold text-tv-navy">{copy.helpFallbackTitle}</h1>
        <p className="text-slate-700">{copy.helpFallbackBody}</p>
        <div className="flex flex-wrap gap-3">
          <a
            href="tel:1930"
            className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-tv-red px-5 py-3 font-bold text-white shadow-sm transition hover:bg-red-700"
          >
            <PhoneIcon className="h-5 w-5" />
            <span>{copy.helplineCta}</span>
          </a>
          <Link
            to="/lab"
            className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-[#E7DEC8] bg-[#F7F1E6] px-4 py-3 font-semibold text-tv-navy transition hover:bg-[#EFE6D6]"
          >
            <LabIcon className="h-5 w-5" />
            <span>{copy.openLab}</span>
          </Link>
        </div>
      </Card>
    </div>
  );
}

export default function App() {
  const { i18n } = useTranslation();
  const { elderMode, toggleElderMode } = useElderMode();

  const currentLang: LangCode =
    i18n.language === 'hi' || i18n.language === 'mr' ? i18n.language : 'en';
  const copy = SHELL_COPY[currentLang];

  const discoveredRoutes = useMemo(() => {
    const collected: FeatureRoute[] = [];
    for (const mod of Object.values(routeModules)) {
      if (Array.isArray(mod.routes)) {
        collected.push(...mod.routes);
      }
    }
    return collected.sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
  }, []);

  const registeredPaths = useMemo(
    () => new Set(discoveredRoutes.map((r) => r.path)),
    [discoveredRoutes],
  );

  const circlePath = resolveFirstPath(discoveredRoutes, ['/circle', '/family'], '/circle');
  const academyPath = resolveFirstPath(discoveredRoutes, ['/academy'], '/academy');
  const helpPath = resolveFirstPath(discoveredRoutes, ['/help', '/rights'], '/help');
  const labPath = resolveFirstPath(discoveredRoutes, ['/lab'], '/lab');

  const desktopNavItems: {
    to: string;
    label: string;
    icon: React.ReactNode;
    end?: boolean;
  }[] = [
    { to: '/', label: copy.home, icon: <HomeIcon className="h-5 w-5 shrink-0" />, end: true },
    { to: circlePath, label: copy.circleDesktop, icon: <CircleIcon className="h-5 w-5 shrink-0" /> },
    { to: academyPath, label: copy.practiceDesktop, icon: <PracticeIcon className="h-5 w-5 shrink-0" /> },
    { to: helpPath, label: copy.helpDesktop, icon: <HelpIcon className="h-5 w-5 shrink-0" /> },
    { to: labPath, label: copy.lab, icon: <LabIcon className="h-5 w-5 shrink-0" /> },
  ];

  const mobileNavItems: {
    to: string;
    label: string;
    icon: React.ReactNode;
    end?: boolean;
  }[] = [
    { to: '/', label: copy.home, icon: <HomeIcon className="h-5 w-5" />, end: true },
    { to: circlePath, label: copy.circleMobile, icon: <CircleIcon className="h-5 w-5" /> },
    { to: academyPath, label: copy.practiceMobile, icon: <PracticeIcon className="h-5 w-5" /> },
    { to: helpPath, label: copy.helpMobile, icon: <HelpIcon className="h-5 w-5" /> },
  ];

  return (
    <div className="min-h-screen bg-tv-canvas text-tv-navy flex flex-col">
      {/* Top Header (all viewports) */}
      <header className="sticky top-0 z-30 border-b border-[#EDE4D3] bg-white/85 backdrop-blur-md">
        <div className="flex w-full items-center justify-between gap-3 px-4 py-2.5 sm:px-6 lg:px-6 lg:py-3">
          <Link to="/" className="flex items-center gap-3 min-h-[44px] focus:outline-none">
            <img
              src="/images/trustvoice-icon.png"
              alt=""
              aria-hidden="true"
              className="h-11 w-11 sm:h-12 sm:w-12 object-contain shrink-0"
            />
            <div className="flex flex-col items-start justify-center">
              <img
                src="/images/trustvoice-wordmark.png"
                alt="TrustVoice"
                className="h-8 sm:h-9 w-auto object-contain object-left"
              />
              <span className="text-xs text-slate-500 hidden sm:block leading-tight mt-0.5 text-left">
                {copy.tagline}
              </span>
            </div>
          </Link>

          <div className="flex items-center gap-2 sm:gap-3">
            {/* Subtle mobile Lab shortcut for judges (<lg) */}
            <NavLink
              to={labPath}
              className={({ isActive }) =>
                `lg:hidden inline-flex min-h-[40px] items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-bold transition ${
                  isActive
                    ? 'border-tv-teal bg-tv-teal text-white'
                    : 'border-[#E7DEC8] bg-[#F7F1E6] text-tv-navy hover:bg-[#EFE6D6]'
                }`
              }
              aria-label={copy.openLab}
            >
              <LabIcon className="h-3.5 w-3.5" />
              <span>{copy.lab}</span>
            </NavLink>

            {/* EN | हि | म segmented pill */}
            <div
              className="flex items-center rounded-full border border-[#E7DEC8] bg-[#F7F1E6] p-0.5"
              role="group"
              aria-label="Language"
            >
              {LANGUAGES.map((lang) => {
                const active = currentLang === lang.code;
                return (
                  <button
                    key={lang.code}
                    type="button"
                    aria-label={lang.aria}
                    aria-pressed={active}
                    onClick={() => void i18n.changeLanguage(lang.code)}
                    className={`min-h-[36px] rounded-full px-2.5 py-1 text-xs font-bold transition sm:px-3 ${
                      active
                        ? 'bg-[#00A6A6] text-white shadow-sm'
                        : 'text-tv-navy hover:bg-white/80'
                    }`}
                  >
                    {lang.label}
                  </button>
                );
              })}
            </div>

            <div className="hidden h-6 w-px bg-[#EDE4D3] sm:block" aria-hidden="true" />

            {/* Elder Mode switch */}
            <button
              type="button"
              role="switch"
              aria-checked={elderMode}
              onClick={toggleElderMode}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full px-2 py-1 text-xs font-bold text-tv-navy transition hover:bg-[#F7F1E6] sm:text-sm"
            >
              <span className="hidden sm:inline">{copy.elderMode}</span>
              <span className="sm:hidden">Aa+</span>
              <span
                aria-hidden="true"
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                  elderMode ? 'bg-[#00A6A6]' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                    elderMode ? 'translate-x-5' : 'translate-x-0.5'
                  }`}
                />
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Body: Desktop Sidebar + Main Content */}
      <div className="flex w-full flex-1">
        {/* Desktop Sidebar (lg:) */}
        <aside
          className="hidden lg:flex lg:sticky lg:top-[73px] lg:h-[calc(100vh-73px)] lg:w-60 lg:shrink-0 lg:flex-col border-r border-[#EDE4D3] bg-white/90 backdrop-blur-sm px-3.5 py-6"
          aria-label="Primary navigation"
        >
          <nav className="space-y-2">
            {desktopNavItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `flex min-h-[48px] items-center gap-3 rounded-xl px-4 py-3 text-sm font-bold transition-all ${
                    isActive
                      ? 'bg-gradient-to-r from-[#009999] to-[#007A82] text-white shadow-sm'
                      : 'text-tv-navy hover:bg-[#F7F1E6]'
                  }`
                }
              >
                {item.icon}
                <span>{item.label}</span>
              </NavLink>
            ))}
          </nav>
        </aside>

        {/* Main Workspace */}
        <main className="w-full flex-1 pb-24 lg:pb-10">
          <div className="w-full max-w-[1400px] px-4 sm:px-6 lg:px-6 py-5">
            <Routes>
              {discoveredRoutes.map((route) => (
                <Route key={route.path} path={route.path} element={route.element} />
              ))}
              {!registeredPaths.has('/circle') && !registeredPaths.has('/family') && (
                <Route path="/circle" element={<FamilyCircleFallback copy={copy} />} />
              )}
              {!registeredPaths.has('/help') && !registeredPaths.has('/rights') && (
                <Route path="/help" element={<HelpReportFallback copy={copy} />} />
              )}
            </Routes>
          </div>
        </main>
      </div>

      {/* Mobile Fixed 4-Tab Bottom Bar (<lg) */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-[#EDE4D3] bg-white/95 backdrop-blur-md lg:hidden"
      >
        <div className="mx-auto grid max-w-lg grid-cols-4">
          {mobileNavItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `flex min-h-[56px] flex-col items-center justify-center gap-1 px-1 py-2 text-xs font-bold transition ${
                  isActive
                    ? 'text-[#00A6A6]'
                    : 'text-slate-600 hover:text-tv-navy'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <span
                    className={`flex h-7 w-12 items-center justify-center rounded-full transition ${
                      isActive ? 'bg-[#00A6A6]/15 text-[#00A6A6]' : ''
                    }`}
                  >
                    {item.icon}
                  </span>
                  <span>{item.label}</span>
                </>
              )}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}
