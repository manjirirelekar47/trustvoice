import { useTranslation } from 'react-i18next';
import { Card, RiskBadge, type FeatureRoute } from '../../shared';

function CallShieldPlaceholder() {
  const { t } = useTranslation('call');
  return (
    <Card className="space-y-3">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{t('title')}</h1>
        <RiskBadge level="low" confidence={0.4} />
      </div>
      <p className="text-slate-600">{t('subtitle')}</p>
      <p className="text-xs text-slate-400">Vertical: features/call (Owner: MR)</p>
    </Card>
  );
}

export const routes: FeatureRoute[] = [
  {
    path: '/',
    labelKey: 'nav',
    ns: 'call',
    order: 1,
    element: <CallShieldPlaceholder />,
  },
];
