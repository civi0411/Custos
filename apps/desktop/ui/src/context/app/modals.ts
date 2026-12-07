import { useState, useCallback, useEffect } from 'react';
import { daemonClient } from '@/api/daemon_client';
import { githubClient } from '@/api/github_client';

export interface UserProfile {
  name: string;
  initials: string;
  tier: string;
  githubUsername?: string;
  avatarUrl?: string;
  isAuthenticated?: boolean;
}

export interface ModalsDeps {
  showToast: (msg: string) => void;
}

const SETUP_ROUTED_TABS = new Set([
  'overview',
  'github',
  'account',
  'repos',
  'providers',
  'cloud',
  'connections',
  'models',
  'oauth',
  'local',
  'runtime',
  'tools',
  'mcp',
  'plugins',
  'skills',
  'extensions',
  'daemon',
  'companion',
  'mobile',
  'sync',
  'diagnostics',
]);

function buildGitHubProfile(user: { login: string; name?: string | null; avatar_url?: string | null }): UserProfile {
  const finalName = user.name || user.login;
  const initials =
    finalName
      .split(' ')
      .filter(Boolean)
      .map((p: string) => p[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() || user.login.slice(0, 2).toUpperCase();
  return {
    name: finalName,
    initials,
    tier: 'GitHub',
    githubUsername: user.login,
    avatarUrl: user.avatar_url || `https://github.com/${encodeURIComponent(user.login)}.png`,
    isAuthenticated: true,
  };
}

export function useModalsSlice({ showToast }: ModalsDeps) {
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [settingsTab, setSettingsTab] = useState<string>('general');
  const [isSetupOpen, setIsSetupOpen] = useState<boolean>(false);
  const [setupTab, setSetupTab] = useState<string>('overview');
  const [aiSetupTab, setAiSetupTab] = useState<
    'local' | 'cloud' | 'routing' | 'subagents' | 'quotas' | 'tools' | 'environments' | 'diagnostics'
  >('local');
  const [isNewSessionOpen, setIsNewSessionOpen] = useState<boolean>(false);
  const [isOpenProjectOpen, setIsOpenProjectOpen] = useState<boolean>(false);
  const [isAddProviderOpen, setIsAddProviderOpen] = useState<boolean>(false);
  const [isPluginsOpen, setIsPluginsOpen] = useState<boolean>(false);
  const [isSkillsOpen, setIsSkillsOpen] = useState<boolean>(false);
  const [isHelpOpen, setIsHelpOpen] = useState<boolean>(false);
  const [isSessionsCollapsed, setIsSessionsCollapsed] = useState<boolean>(false);

  const openPlugins = useCallback(() => setIsPluginsOpen(true), []);
  const openSkills = useCallback(() => setIsSkillsOpen(true), []);
  const openHelp = useCallback(() => setIsHelpOpen(true), []);

  const [isGitHubAuthOpen, setIsGitHubAuthOpen] = useState<boolean>(false);
  const openGitHubAuth = useCallback(() => setIsGitHubAuthOpen(true), []);

  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(false);
  const toggleSidebar = useCallback(() => setIsSidebarCollapsed((prev) => !prev), []);
  const [isRecentActivityOpen, setIsRecentActivityOpen] = useState<boolean>(false);

  const [userProfile, setUserProfile] = useState<UserProfile>(() => {
    try {
      const saved = localStorage.getItem('custos_user_profile');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object' && parsed.isAuthenticated && parsed.githubUsername) {
          return parsed as UserProfile;
        }
      }
    } catch {}
    return {
      name: '',
      initials: '',
      tier: '',
      githubUsername: undefined,
      avatarUrl: undefined,
      isAuthenticated: false,
    };
  });

  useEffect(() => {
    try {
      localStorage.setItem('custos_user_profile', JSON.stringify(userProfile));
    } catch {}
  }, [userProfile]);

  // Auto-hydrate real GitHub CLI account on startup unless user explicitly hid it.
  useEffect(() => {
    let cancelled = false;
    const hiddenByUser = (() => {
      try {
        return sessionStorage.getItem('custos_github_hidden') === '1';
      } catch {
        return false;
      }
    })();
    if (hiddenByUser) return;

    githubClient
      .getOverview()
      .then((overview) => {
        if (cancelled) return;
        if (overview?.authenticated && overview.viewer?.login) {
          setUserProfile(buildGitHubProfile(overview.viewer));
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, []);

  const handleGitHubLogin = useCallback(
    async (account: { username: string; name?: string; avatar_url?: string }) => {
      try {
        const status = await daemonClient.getGitHubAuthStatus();
        if (!status.authenticated || !status.user?.login || status.user.login !== account.username) {
          throw new Error(status.error || 'GitHub account has not been verified by the daemon.');
        }
        const updated = buildGitHubProfile(status.user);
        setUserProfile(updated);
        try {
          sessionStorage.removeItem('custos_github_hidden');
          localStorage.setItem('custos_user_profile', JSON.stringify(updated));
          localStorage.removeItem('custos_github_token');
        } catch {}

        showToast(`Connected GitHub account @${account.username}`);
        return true;
      } catch (err: any) {
        showToast(`GitHub login failed: ${err?.message || err}`);
        return false;
      }
    },
    [showToast]
  );

  const handleGitHubLogout = useCallback(() => {
    const unauthProfile: UserProfile = {
      name: '',
      initials: '',
      tier: '',
      githubUsername: undefined,
      avatarUrl: undefined,
      isAuthenticated: false,
    };
    setUserProfile(unauthProfile);
    try {
      sessionStorage.setItem('custos_github_hidden', '1');
      localStorage.setItem('custos_user_profile', JSON.stringify(unauthProfile));
      localStorage.removeItem('custos_github_token');
    } catch {}
    showToast('Account hidden in Custos. GitHub CLI credentials remain on this machine.');
  }, [showToast]);

  const openSetup = useCallback((tab?: string) => {
    setSetupTab(tab || 'overview');
    setIsSettingsOpen(false);
    setIsSetupOpen(true);
  }, []);

  const openSettings = useCallback(
    (tab?: string) => {
      const normalized = (tab || 'general').toLowerCase();
      // Route setup-domain aliases (providers, models, mcp, github, daemon) cleanly to Setup Hub.
      if (SETUP_ROUTED_TABS.has(normalized)) {
        openSetup(normalized);
        return;
      }
      setSettingsTab(normalized);
      setIsSetupOpen(false);
      setIsSettingsOpen(true);
    },
    [openSetup]
  );

  const openAiSetup = useCallback(
    (tab?: 'local' | 'cloud' | 'routing' | 'subagents' | 'quotas' | 'tools' | 'environments' | 'diagnostics') => {
      if (tab === 'quotas') {
        openSettings('usage');
        return;
      }
      openSetup(tab || 'models');
    },
    [openSettings, openSetup]
  );

  return {
    isSettingsOpen,
    setIsSettingsOpen,
    settingsTab,
    setSettingsTab,
    openSettings,
    isSetupOpen,
    setIsSetupOpen,
    setupTab,
    setSetupTab,
    openSetup,
    isAiSetupOpen: isSetupOpen,
    setIsAiSetupOpen: setIsSetupOpen,
    aiSetupTab,
    setAiSetupTab,
    openAiSetup,
    isNewSessionOpen,
    setIsNewSessionOpen,
    isOpenProjectOpen,
    setIsOpenProjectOpen,
    isAddProviderOpen,
    setIsAddProviderOpen,
    isPluginsOpen,
    setIsPluginsOpen,
    openPlugins,
    isSkillsOpen,
    setIsSkillsOpen,
    openSkills,
    isHelpOpen,
    setIsHelpOpen,
    openHelp,
    isSessionsCollapsed,
    setIsSessionsCollapsed,
    isGitHubAuthOpen,
    setIsGitHubAuthOpen,
    openGitHubAuth,
    handleGitHubLogin,
    handleGitHubLogout,
    userProfile,
    setUserProfile,
    isSidebarCollapsed,
    setIsSidebarCollapsed,
    toggleSidebar,
    isRecentActivityOpen,
    setIsRecentActivityOpen,
  };
}
