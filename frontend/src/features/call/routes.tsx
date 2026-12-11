import type { FeatureRoute } from '../../shared';
import { CirclePage } from './CirclePage';
import { CircleVerifyLinkPage } from './CircleVerifyLinkPage';
import { FamilySimPage } from './FamilySimPage';
import { HomePage } from './HomePage';
import { LiveCallPage } from './LiveCallPage';
import { QuickCheckPage } from './QuickCheckPage';
import { VerifyCallPage } from './VerifyCallPage';

export const routes: FeatureRoute[] = [
  {
    path: '/',
    labelKey: 'navHome',
    ns: 'call',
    order: 1,
    element: <HomePage />,
  },
  {
    path: '/live',
    labelKey: 'navLive',
    ns: 'call',
    order: 2,
    element: <LiveCallPage />,
  },
  {
    path: '/quick-check',
    labelKey: 'quick.title',
    ns: 'call',
    order: 3,
    element: <QuickCheckPage />,
  },
  {
    path: '/verify',
    labelKey: 'navVerify',
    ns: 'call',
    order: 4,
    element: <VerifyCallPage />,
  },
  {
    path: '/circle',
    labelKey: 'navCircle',
    ns: 'call',
    order: 5,
    element: <CirclePage />,
  },
  {
    path: '/circle-verify/:token',
    labelKey: 'verify.title',
    ns: 'call',
    order: 98,
    element: <CircleVerifyLinkPage />,
  },
  {
    path: '/family',
    labelKey: 'verify.simLabel',
    ns: 'call',
    order: 99,
    element: <FamilySimPage />,
  },
];
