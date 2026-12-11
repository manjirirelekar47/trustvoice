import type { FeatureRoute } from '../../shared';
import { CircleVerifyLinkPage } from './CircleVerifyLinkPage';
import { FamilySimulatorPage } from './pages/FamilySimulatorPage';
import { LiveCallPage } from './pages/LiveCallPage';
import { QuickCheckPage } from './pages/QuickCheckPage';
import { TrustedCirclePage } from './pages/TrustedCirclePage';

export const routes: FeatureRoute[] = [
  {
    path: '/',
    labelKey: 'nav',
    ns: 'call',
    order: 1,
    element: <LiveCallPage />,
  },
  {
    path: '/quick-check',
    labelKey: 'actions.quickCheck',
    ns: 'call',
    order: 10,
    element: <QuickCheckPage />,
  },
  {
    path: '/circle',
    labelKey: 'circle.title',
    ns: 'call',
    order: 11,
    element: <TrustedCirclePage />,
  },
  {
    path: '/family',
    labelKey: 'familySim.title',
    ns: 'call',
    order: 12,
    element: <FamilySimulatorPage />,
  },
  {
    path: '/circle-verify/:token',
    labelKey: 'hold.title',
    ns: 'call',
    order: 98,
    element: <CircleVerifyLinkPage />,
  },
];
