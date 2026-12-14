import React from 'react';
import { MotionConfig } from 'framer-motion';
import { HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AppProvider, useAppContext } from './context/AppContext';
import { GovernanceProvider } from './context/GovernanceContext';
import { JobRegistryProvider } from './context/JobRegistryContext';
import { RootLayout } from './app/layout';
import { ErrorBoundary } from './components/common/ErrorBoundary';

// Sovereign Studio Canvas & Core Management Views (secondary rooms lazy-split)
import { StudioPage } from './app/studio/page';

const BotsRoomPage = React.lazy(() =>
  import('./app/bots/page').then((m) => ({ default: m.BotsRoomPage })),
);
const HistoryPage = React.lazy(() =>
  import('./app/history/page').then((m) => ({ default: m.HistoryPage })),
);
const DashboardPage = React.lazy(() =>
  import('./app/dashboard/page').then((m) => ({ default: m.DashboardPage })),
);

const AppearanceMotionConfig: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { appearance } = useAppContext();
  return (
    <MotionConfig reducedMotion={appearance.reduceMotion ? 'always' : 'user'}>
      {children}
    </MotionConfig>
  );
};

export const App: React.FC = () => {
  return (
    <ErrorBoundary>
      <JobRegistryProvider>
        <AppProvider>
          <AppearanceMotionConfig>
            <GovernanceProvider>
            <HashRouter>
              <React.Suspense fallback={null}>
                <Routes>
                  <Route path="/" element={<RootLayout />}>
                    {/* Sovereign Studio Canvas: Room 1 (Maker / Workspaces) */}
                    <Route index element={<StudioPage />} />
                    <Route path="studio" element={<StudioPage />} />
                    <Route path="studio/:sessionId" element={<StudioPage />} />

                    {/* Dedicated Boss & Bots Room: Room 2 (Manager / Delegation & Approval) */}
                    <Route path="bots" element={<BotsRoomPage />} />

                    {/* Operational Supervision & Cross-Workbench History: Room 3 (Observer) */}
                    <Route path="dashboard" element={<DashboardPage />} />
                    <Route path="conversations" element={<HistoryPage kind="conversations" />} />
                    <Route path="tasks" element={<HistoryPage kind="tasks" />} />

                    {/* Catch-all fallback directly to Studio */}
                    <Route path="*" element={<Navigate to="/" replace />} />
                  </Route>
                </Routes>
              </React.Suspense>
            </HashRouter>
            </GovernanceProvider>
          </AppearanceMotionConfig>
        </AppProvider>
      </JobRegistryProvider>
    </ErrorBoundary>
  );
};

export default App;
