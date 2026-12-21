import type { TranslationDictionary } from '../types';

export const en: TranslationDictionary = {
  nav: {
    overview: 'Overview',
    workbenches: 'Workbenches',
    bots: 'Boss & Bots',
    docs: 'Docs',
    changelog: 'Changelog',
    download: 'Download',
    quickSearch: 'Search',
    themeDay: 'Day',
    themeStudio: 'Studio',
  },
  hero: {
    greetingPill: 'Local-first · Uncluttered · Whisper-quiet all day',
    title: 'A warm local home for daily work and AI companions',
    subtitle:
      'Unite 4 specialist Workbenches, Snowy Owl Boss & custom Bots, and full local AI agent supervision on your machine.',
    ctaPrimary: 'Download Custos Free',
    ctaSecondary: 'Explore Workbenches',
    metaLine:
      'Free & Open Source · macOS · Windows · Linux · iOS & Android · No account required',
    worksWithLabel: 'Works with the AI you already use — zero lock-in',
    offlineBadge: 'Offline',
  },
  whyCustos: {
    kicker: 'Why Custos?',
    heading: 'From scattered chat tabs to one calm local home',
    subheading:
      'Keep durable project memory on your drive, draft safely on isolated branches, and hibernate idle tools.',
    beforeTitle: 'Scattered AI tabs & tools',
    beforePoints: [
      'Project context disappears across dozens of ephemeral browser chat tabs.',
      'Unchecked automated edits overwrite your important source files directly.',
      'Always-on background helpers quietly drain laptop memory and battery.',
    ],
    afterTitle: 'Inside your Custos home',
    afterPoints: [
      'Projects, notes, and memory live durably on your personal drive.',
      'Draft-first branches pause politely for approval before sensitive steps.',
      'Only active workbenches wake while closed ones sleep at 0% CPU.',
    ],
    metrics: [
      {
        value: '100%',
        label: 'Local storage right on your personal drive',
        accent: 'sky',
      },
      {
        value: '0',
        label: 'Unapproved risky edits touching main files',
        accent: 'amber',
      },
      {
        value: '0% CPU',
        label: 'Background load when workbenches close',
        accent: 'mint',
      },
    ],
  },
  overviewSections: {
    roomsKicker: '5 core spaces & agent control flows',
    roomsHeading: 'From calm work to Boss delegation and live agent supervision',
    roomsSubheading:
      'Move effortlessly across Work, Team, Agent Supervision, ⌘K Command Center, and Setup Hub.',
    wbTeaserKicker: '4 specialist workbenches',
    wbTeaserHeading: 'All 4 workbenches in the top bar — 1-click download & instant open',
    wbTeaserSubheading:
      'Copilot is built in; Coding, Research, and Quant auto-detect when present or download and open immediately.',
    wbExploreCta: 'Explore all 4 Workbenches in detail',
    botsTeaserKicker: 'Boss & Bots · Agent Supervision · Custos Mobile',
    botsTeaserHeading: 'Orchestrate Boss, supervise every agent run, and sign off on mobile',
    botsTeaserSubheading:
      'Brief Snowy Owl Boss once, collaborate with topic-scoped Bots, and approve waiting cards via QR.',
    botsExploreCta: 'Meet Boss & Specialist Bots',
    stepsKicker: 'Ready in minutes',
    stepsHeading: 'Three calm steps to move into Custos',
    steps: [
      {
        num: '01',
        title: 'Install and open Copilot instantly',
        desc: 'Set up on your desktop in under a minute with zero mandatory account sign-up.',
      },
      {
        num: '02',
        title: 'Connect your trusted AI models',
        desc: 'Plug in your own Claude, OpenAI, Gemini, or Copilot access, or run offline via Ollama.',
      },
      {
        num: '03',
        title: 'Wake workbenches and pair Mobile QR',
        desc: 'Enable Coding, Research, or Quant on demand and scan a live QR code for remote approvals.',
      },
    ],
  },
  closing: {
    pill: 'Free · Local-first · Human-approved',
    heading: 'Ready for a calmer workspace with Custos?',
    subheading:
      'Free to download, privately stored on your own drive, and designed around clear human sign-off.',
    ctaPrimary: 'Download Custos Free',
    ctaSecondary: 'Read Getting Started',
  },
  faq: {
    kicker: 'Quick FAQ',
    heading: 'Four clear answers before moving in',
    items: [
      {
        q: 'Do I need coding skills to use Custos?',
        a: 'Not at all. Custos opens with the friendly Copilot room for daily notes and drafts while specialist workbenches stay tucked away.',
      },
      {
        q: 'Which AI models can I connect?',
        a: 'Bring your own Claude, OpenAI, Gemini, or GitHub Copilot setup directly, or run 100% offline local models through Ollama.',
      },
      {
        q: 'Will extra workbenches slow down my laptop?',
        a: 'No. Whenever you close a specialist workbench tab, its background processes hibernate automatically at 0% CPU.',
      },
      {
        q: 'How does Custos Mobile pair with my computer?',
        a: 'Scan the encrypted QR code displayed on your desktop screen to monitor progress and approve waiting steps from your phone.',
      },
    ],
  },
  docsUi: {
    searchPlaceholder: 'Search product guides...',
    onThisPage: 'On this page',
    readMinutesSuffix: 'min read',
    prevLabel: 'Previous',
    nextLabel: 'Next',
    selectGuideLabel: 'Select guide',
  },
  changelogUi: {
    kicker: 'Product Changelog',
    heading: 'Calm, steady improvements across your Custos home',
    subheading:
      'Follow structured releases across Workbenches, Boss & Bots teamwork, Custos Mobile, and battery efficiency.',
    allFilter: 'All updates',
    filters: {
      workbenches: 'Workbenches',
      bots: 'Boss & Bots',
      mobile: 'Custos Mobile',
      performance: 'Performance & Themes',
    },
    howToUpdateHint:
      'Already using Custos? Open Settings > Check for Updates to upgrade in place while keeping local projects intact.',
  },
  downloadUi: {
    kicker: 'Download Custos Free',
    heading: 'Bring Custos to your computer and phone',
    subheading:
      'Install in under a minute with Copilot ready; enable specialist workbenches whenever your work needs them.',
    forYourDevice: 'For your device',
    trustItems: [
      'Installs cleanly in under 1 minute',
      'No mandatory account sign-up',
      'Disabling workbenches never deletes local files',
    ],
    addonsKicker: 'Workbenches & Add-ons',
    addonsHeading: 'Enable only what helps — inactive tools sleep',
    searchPlaceholder: 'Search Coding, PDF, Ollama, Red Panda...',
    defaultBadge: 'Built-in',
    onDemandBadge: '1-click download',
    detailsCta: 'Details & Install',
  },
  footer: {
    tagline: 'A warm, uncluttered local home for everyday work and specialist AI companions.',
    note: 'Built for calm focus, local-first privacy, and clear human sign-off.',
    copyright: 'Custos 2026 · Crafted for a calmer everyday workspace.',
  },
};
