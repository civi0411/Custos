import type { MascotAccent } from '../data/productDocsTypes';
import type { ShowcaseSlotId } from '../data/showcaseClips';

export type Locale = 'vi' | 'en' | 'de' | 'zh';

export type LocalizedText = Record<Locale, string>;

export function pickLocale(locale: Locale, map: LocalizedText): string {
  return map[locale] ?? map.en;
}

export interface FaqItem {
  q: string;
  a: string;
}

export interface TranslationDictionary {
  nav: {
    overview: string;
    workbenches: string;
    bots: string;
    docs: string;
    changelog: string;
    download: string;
    quickSearch: string;
    themeDay: string;
    themeStudio: string;
  };
  hero: {
    greetingPill: string;
    title: string;
    subtitle: string;
    ctaPrimary: string;
    ctaSecondary: string;
    metaLine: string;
    worksWithLabel: string;
    offlineBadge: string;
  };
  whyCustos: {
    kicker: string;
    heading: string;
    subheading: string;
    beforeTitle: string;
    beforePoints: [string, string, string];
    afterTitle: string;
    afterPoints: [string, string, string];
    metrics: {
      value: string;
      label: string;
      accent: MascotAccent;
    }[];
  };
  overviewSections: {
    roomsKicker: string;
    roomsHeading: string;
    roomsSubheading: string;
    wbTeaserKicker: string;
    wbTeaserHeading: string;
    wbTeaserSubheading: string;
    wbExploreCta: string;
    botsTeaserKicker: string;
    botsTeaserHeading: string;
    botsTeaserSubheading: string;
    botsExploreCta: string;
    stepsKicker: string;
    stepsHeading: string;
    steps: { num: string; title: string; desc: string }[];
  };
  closing: {
    pill: string;
    heading: string;
    subheading: string;
    ctaPrimary: string;
    ctaSecondary: string;
  };
  faq: {
    kicker: string;
    heading: string;
    items: FaqItem[];
  };
  docsUi: {
    searchPlaceholder: string;
    onThisPage: string;
    readMinutesSuffix: string;
    prevLabel: string;
    nextLabel: string;
    selectGuideLabel: string;
    englishFallbackNote?: string;
  };
  changelogUi: {
    kicker: string;
    heading: string;
    subheading: string;
    allFilter: string;
    filters: {
      workbenches: string;
      bots: string;
      mobile: string;
      performance: string;
    };
    howToUpdateHint: string;
  };
  downloadUi: {
    kicker: string;
    heading: string;
    subheading: string;
    forYourDevice: string;
    trustItems: [string, string, string];
    addonsKicker: string;
    addonsHeading: string;
    searchPlaceholder: string;
    defaultBadge: string;
    onDemandBadge: string;
    detailsCta: string;
  };
  footer: {
    tagline: string;
    note: string;
    copyright: string;
  };
}

export interface DeepWorkbenchCapability {
  iconKey: string;
  title: LocalizedText;
  desc: LocalizedText;
}

export interface DeepWorkbenchSlide {
  slotId: ShowcaseSlotId;
  iconKey: string;
  title: LocalizedText;
  summary: LocalizedText;
}

export interface DeepWorkbenchEntry {
  id: 'copilot' | 'coding' | 'research' | 'quant';
  mascot: string;
  accent: MascotAccent;
  isDefault: boolean;
  docSlug: string;
  name: LocalizedText;
  tagline: LocalizedText;
  statusBadge: LocalizedText;
  bestFor: LocalizedText;
  slides: DeepWorkbenchSlide[];
  capabilities: [
    DeepWorkbenchCapability,
    DeepWorkbenchCapability,
    DeepWorkbenchCapability,
    DeepWorkbenchCapability,
    DeepWorkbenchCapability,
    DeepWorkbenchCapability,
  ];
}

export interface DeepBotPersona {
  id: string;
  mascot: string;
  accent: MascotAccent;
  workbench: 'Copilot' | 'Coding' | 'Research' | 'Quant';
  name: LocalizedText;
  role: LocalizedText;
  specialty: LocalizedText;
  safetyBoundary: LocalizedText;
}

export interface DeepTeamPillar {
  iconKey: string;
  accent: MascotAccent;
  title: LocalizedText;
  desc: LocalizedText;
}

export type ChangelogCategory = 'workbenches' | 'bots' | 'mobile' | 'performance';

export interface ChangelogReleaseEntry {
  version: string;
  date: string;
  accent: MascotAccent;
  mascot: string;
  tag: LocalizedText;
  title: LocalizedText;
  summary: LocalizedText;
  items: {
    category: ChangelogCategory;
    text: LocalizedText;
  }[];
}
