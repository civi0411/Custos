import React from 'react';
import { HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AppProvider } from './context/AppContext';
import { GovernanceProvider } from './context/GovernanceContext';
import { JobRegistryProvider } from './context/JobRegistryContext';
import { RootLayout } from './app/layout';
import { ErrorBoundary } from './components/common/ErrorBoundary';

// Sovereign Studio Canvas & Core Management Views
import { StudioPage } from './app/studio/page';
import { BotsRoomPage } from './app/bots/page';
import { HistoryPage } from './app/history/page';
import { DashboardPage } from './app/dashboard/page';

export const App: React.FC = () => {
  return (
    <ErrorBoundary>
      <JobRegistryProvider>
        <AppProvider>
          <GovernanceProvider>
            <HashRouter>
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
            </HashRouter>
          </GovernanceProvider>
        </AppProvider>
      </JobRegistryProvider>
    </ErrorBoundary>
  );
};

export default App;
