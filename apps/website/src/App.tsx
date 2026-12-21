import React, { Suspense, lazy, useEffect, useState } from 'react';
import { I18nProvider } from './i18n/context';
import { ThemeProvider } from './theme/ThemeContext';
import { Navbar, type WebsiteRoute } from './components/sections/Navbar';
import { HeroBeamWindow } from './components/sections/HeroBeamWindow';
import { WhyCustosSection } from './components/sections/WhyCustosSection';
import { RoomsSection } from './components/sections/RoomsSection';
import { OverviewHighlightsSection } from './components/sections/OverviewHighlightsSection';
import { ShowcaseCatalogSection } from './components/showcase/ShowcaseCatalogSection';
import { ComparisonFaqSection } from './components/sections/ComparisonFaqSection';
import { ClosingCtaSection } from './components/sections/ClosingCtaSection';
import { GetCustosFooter } from './components/sections/GetCustosFooter';
import { ScrollProgressBar } from './components/ui/ScrollProgressBar';
import type { WorkbenchTopicId } from './data/topicCatalog';

const CommandPalette = lazy(() =>
  import('./components/ui/CommandPalette').then((m) => ({ default: m.CommandPalette }))
);
const WorkbenchesPage = lazy(() =>
  import('./pages/WorkbenchesPage').then((m) => ({ default: m.WorkbenchesPage }))
);
const BotsPage = lazy(() =>
  import('./pages/BotsPage').then((m) => ({ default: m.BotsPage }))
);
const DocsPage = lazy(() =>
  import('./pages/DocsPage').then((m) => ({ default: m.DocsPage }))
);
const ChangelogPage = lazy(() =>
  import('./pages/ChangelogPage').then((m) => ({ default: m.ChangelogPage }))
);
const EcosystemHubPage = lazy(() =>
  import('./pages/EcosystemHubPage').then((m) => ({ default: m.EcosystemHubPage }))
);

interface ParsedHashState {
  route: WebsiteRoute;
  docSlug?: string;
  hubItemId?: string;
  focusTopic?: WorkbenchTopicId;
  scrollSection?: string;
}

function parseTopic(raw?: string): WorkbenchTopicId | undefined {
  if (raw === 'copilot' || raw === 'assistant') return 'copilot';
  if (raw === 'coding') return 'coding';
  if (raw === 'research') return 'research';
  if (raw === 'quant') return 'quant';
  return undefined;
}

function parseHash(): ParsedHashState {
  if (typeof window === 'undefined') return { route: 'home' };
  const raw = window.location.hash.replace(/^#\/?/, '').trim();
  const lower = raw.toLowerCase();

  if (
    lower.startsWith('workbenches') ||
    lower.startsWith('features') ||
    lower.startsWith('showcase') ||
    lower.startsWith('clips')
  ) {
    const parts = lower.split('/');
    return {
      route: 'workbenches',
      focusTopic: parseTopic(parts[1]),
    };
  }
  if (lower.startsWith('bots') || lower.startsWith('team')) {
    return { route: 'bots' };
  }
  if (lower.startsWith('docs')) {
    const parts = raw.split('/');
    const slugPart = parts[1]?.split('#')[0];
    return { route: 'docs', docSlug: slugPart };
  }
  if (lower.startsWith('changelog') || lower.startsWith('releases') || lower.startsWith('updates')) {
    return { route: 'changelog' };
  }
  if (
    lower.startsWith('download') ||
    lower.startsWith('hub') ||
    lower.startsWith('plugins')
  ) {
    const parts = raw.split('/');
    return { route: 'download', hubItemId: parts[1] };
  }
  return { route: 'home' };
}

export const App: React.FC = () => {
  const [loc, setLoc] = useState<ParsedHashState>(parseHash);
  const [paletteOpen, setPaletteOpen] = useState(false);

  useEffect(() => {
    const onHashChange = () => setLoc(parseHash());
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setPaletteOpen(false);
      }
    };
    window.addEventListener('hashchange', onHashChange);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('hashchange', onHashChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  useEffect(() => {
    if (loc.route === 'home' && loc.scrollSection) {
      const id = loc.scrollSection;
      window.requestAnimationFrame(() => {
        document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
      });
    }
  }, [loc.route, loc.scrollSection]);

  const navigate = (nextRoute: WebsiteRoute, nextSub?: string) => {
    const nextTopic = nextRoute === 'workbenches' ? parseTopic(nextSub) : undefined;
    const nextDocSlug = nextRoute === 'docs' ? nextSub : undefined;
    const nextHubItem = nextRoute === 'download' ? nextSub : undefined;
    const nextScroll = nextRoute === 'home' ? nextSub : undefined;

    const nextHash =
      nextRoute === 'home'
        ? '#/'
        : nextRoute === 'workbenches' && nextTopic
          ? `#/workbenches/${nextTopic}`
          : nextRoute === 'docs' && nextDocSlug
            ? `#/docs/${nextDocSlug}`
            : nextRoute === 'download' && nextHubItem
              ? `#/download/${nextHubItem}`
              : `#/${nextRoute}`;

    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    }
    setLoc({
      route: nextRoute,
      focusTopic: nextTopic,
      docSlug: nextDocSlug,
      hubItemId: nextHubItem,
      scrollSection: nextScroll,
    });
    if (!nextScroll) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  return (
    <ThemeProvider>
      <I18nProvider>
        <div className="custos-paper-canvas relative flex min-h-dvh flex-col text-[var(--c-ink)] selection:bg-[var(--accent-amber-bg)] selection:text-[var(--c-ink)]">
          <ScrollProgressBar />
          <Navbar
            route={loc.route}
            onNavigate={navigate}
            onOpenPalette={() => setPaletteOpen(true)}
          />

          {paletteOpen && (
            <Suspense fallback={null}>
              <CommandPalette
                open={paletteOpen}
                onClose={() => setPaletteOpen(false)}
                onNavigate={navigate}
              />
            </Suspense>
          )}

          <main id="main-content" key={loc.route} className="flex-1">
            {loc.route === 'home' && (
              <div className="custos-page-enter">
                <HeroBeamWindow onNavigate={navigate} />
                <WhyCustosSection onNavigate={navigate} />
                <RoomsSection />
                <OverviewHighlightsSection onNavigate={navigate} />
                <ShowcaseCatalogSection onNavigate={navigate} />
                <ComparisonFaqSection />
                <ClosingCtaSection onNavigate={navigate} />
              </div>
            )}

            {loc.route !== 'home' && (
              <Suspense
                fallback={
                  <div className="flex min-h-[60dvh] items-center justify-center text-sm text-[var(--c-muted)]">
                    ...
                  </div>
                }
              >
                {loc.route === 'workbenches' && (
                  <WorkbenchesPage
                    initialTopic={loc.focusTopic}
                    onNavigate={navigate}
                  />
                )}
                {loc.route === 'bots' && <BotsPage onNavigate={navigate} />}
                {loc.route === 'docs' && (
                  <DocsPage
                    activeSlug={loc.docSlug}
                    onSelectSlug={(slug) => navigate('docs', slug)}
                  />
                )}
                {loc.route === 'changelog' && (
                  <ChangelogPage onNavigate={navigate} />
                )}
                {loc.route === 'download' && (
                  <EcosystemHubPage
                    initialItemId={loc.hubItemId}
                    onNavigate={navigate}
                  />
                )}
              </Suspense>
            )}
          </main>

          <GetCustosFooter onNavigate={navigate} />
        </div>
      </I18nProvider>
    </ThemeProvider>
  );
};

export default App;
