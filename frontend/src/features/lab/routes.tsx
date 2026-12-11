import { useTranslation } from 'react-i18next';
import { Card, type FeatureRoute } from '../../shared';

function EngineLabPlaceholder() {
  const { t } = useTranslation('lab');
  return (
    <Card className="space-y-3">
      <h1 className="text-2xl font-bold">{t('title')}</h1>
      <p className="text-slate-600">{t('subtitle')}</p>
      <p className="text-xs text-slate-400">Vertical: features/lab (Owner: SP)</p>
    </Card>
  );
}

export const routes: FeatureRoute[] = [
  {
    path: '/lab',
    labelKey: 'nav',
    ns: 'lab',
    order: 2,
    element: <EngineLabPlaceholder />,
  },
];
