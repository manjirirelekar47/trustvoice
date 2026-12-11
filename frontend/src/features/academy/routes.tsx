import type { FeatureRoute } from '../../shared';
import { AcademyPage } from './AcademyPage';

export const routes: FeatureRoute[] = [
  {
    path: '/academy',
    labelKey: 'nav',
    ns: 'academy',
    order: 3,
    element: <AcademyPage />,
  },
];
