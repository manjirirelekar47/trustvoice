import type { FeatureRoute } from '../../shared';
import { EngineLabPage } from './EngineLabPage';

export const routes: FeatureRoute[] = [
  {
    path: '/lab',
    labelKey: 'nav',
    ns: 'lab',
    order: 2,
    element: <EngineLabPage />,
  },
];
