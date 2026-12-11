import type { FeatureRoute } from '../../shared';
import { AcademyPage } from './AcademyPage';
import { HelpPage } from './HelpPage';

export const routes: FeatureRoute[] = [
  {
    path: '/academy',
    labelKey: 'nav',
    ns: 'academy',
    order: 6,
    element: <AcademyPage />,
  },
  {
    path: '/help',
    labelKey: 'tabs.rights',
    ns: 'academy',
    order: 7,
    element: <HelpPage />,
  },
];
