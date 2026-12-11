import { useMemo } from 'react';
import { NavLink, Route, Routes } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button, useElderMode, type FeatureRoute, type LangCode } from '../shared';

const routeModules = import.meta.glob<{ routes?: FeatureRoute[] }>(
  '../features/*/routes.tsx',
  { eager: true },
);

const LANGUAGES: { code: LangCode; label: string }[] = [
  { code: 'en', label: 'EN' },
  { code: 'hi', label: 'हिं' },
  { code: 'mr', label: 'मरा' },
];

export default function App() {
  const { t, i18n } = useTranslation();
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

  return (
    <div className="min-h-screen flex flex-col">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <span className="text-xl font-bold tracking-tight text-indigo-700">TrustVoice</span>
            <nav className="flex flex-wrap items-center gap-1" aria-label="Primary">
              {discoveredRoutes.map((route) => (
                <NavLink
                  key={route.path}
                  to={route.path}
                  end={route.path === '/'}
                  className={({ isActive }) =>
                    `rounded-lg px-3 py-1.5 text-sm font-semibold transition ${
                      isActive
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`
                  }
                >
                  {t(route.labelKey, { ns: route.ns })}
                </NavLink>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex rounded-lg border border-slate-300 bg-slate-50 p-0.5">
              {LANGUAGES.map((lang) => (
                <button
                  key={lang.code}
                  type="button"
                  onClick={() => void i18n.changeLanguage(lang.code)}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                    i18n.language === lang.code
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {lang.label}
                </button>
              ))}
            </div>
            <Button
              variant={elderMode ? 'primary' : 'secondary'}
              onClick={toggleElderMode}
              aria-pressed={elderMode}
            >
              {elderMode ? 'Elder Mode: ON' : 'Elder Mode'}
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">
        <Routes>
          {discoveredRoutes.map((route) => (
            <Route key={route.path} path={route.path} element={route.element} />
          ))}
        </Routes>
      </main>
    </div>
  );
}
