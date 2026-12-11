import { useTranslation } from 'react-i18next';
import { Card, type FeatureRoute } from '../../shared';

function AcademyPlaceholder() {
  const { t } = useTranslation('academy');
  return (
    <Card className="space-y-3">
      <h1 className="text-2xl font-bold">{t('title')}</h1>
      <p className="text-slate-600">{t('subtitle')}</p>
      <p className="text-xs text-slate-400">Vertical: features/academy (Owner: SG)</p>
    </Card>
  );
}

export const routes: FeatureRoute[] = [
  {
    path: '/academy',
    labelKey: 'nav',
    ns: 'academy',
    order: 3,
    element: <AcademyPlaceholder />,
  },
];
