import type { TranslationDictionary } from '../types';

export const de: TranslationDictionary = {
  nav: {
    overview: 'Übersicht',
    workbenches: 'Workbenches',
    bots: 'Boss & Bots',
    docs: 'Doku',
    changelog: 'Changelog',
    download: 'Download',
    quickSearch: 'Suche',
    themeDay: 'Day',
    themeStudio: 'Studio',
  },
  hero: {
    greetingPill: 'Lokal gespeichert · Aufgeräumt · Flüsterleise den ganzen Tag',
    title: 'Ein ruhiges lokales Zuhause für Alltag und KI-Begleiter',
    subtitle:
      'Vereinen Sie 4 spezialisierte Workbenches, Snowy Owl Boss & eigene Bots sowie vollständige lokale Agenten-Aufsicht auf Ihrem Rechner.',
    ctaPrimary: 'Custos kostenlos laden',
    ctaSecondary: 'Workbenches entdecken',
    metaLine:
      'Kostenlos & Open Source · macOS · Windows · Linux · iOS & Android · Ohne Konto nutzbar',
    worksWithLabel: 'Nutzt Ihre vorhandenen KI-Modelle direkt — ohne Abo-Bindung',
    offlineBadge: 'Offline',
  },
  whyCustos: {
    kicker: 'Warum Custos?',
    heading: 'Von verstreuten Chat-Tabs zu einem ruhigen Zuhause',
    subheading:
      'Bewahren Sie Projektkontext dauerhaft lokal, testen Sie Änderungen in Entwürfen und schonen Sie Ihren Akku.',
    beforeTitle: 'Verstreute KI-Tabs & Einzelfenster',
    beforePoints: [
      'Wichtiger Projektkontext geht zwischen dutzenden flüchtigen Browser-Tabs verloren.',
      'Ungeprüfte Änderungen überschreiben Ihre Originaldateien ohne Sicherheitsnetz direkt.',
      'Daueraktive Hintergrundhelfer belasten Arbeitsspeicher und Laptop-Akku spürbar.',
    ],
    afterTitle: 'In Ihrem Custos-Zuhause',
    afterPoints: [
      'Projekte, Notizen und Gedächtnis bleiben dauerhaft auf Ihrer eigenen Festplatte.',
      'Isolierte Entwurfszweige bitten höflich um Freigabe vor sensiblen Schritten.',
      'Nur geöffnete Workbenches laufen, geschlossene ruhen sofort bei 0% CPU.',
    ],
    metrics: [
      {
        value: '100%',
        label: 'Lokale Speicherung auf Ihrer eigenen Festplatte',
        accent: 'sky',
      },
      {
        value: '0',
        label: 'Ungeprüfte Eingriffe in Ihre wichtigen Hauptdateien',
        accent: 'amber',
      },
      {
        value: '0% CPU',
        label: 'Hintergrundlast bei geschlossenen Workbenches',
        accent: 'mint',
      },
    ],
  },
  overviewSections: {
    roomsKicker: '5 Kernräume & Agenten-Steuerung',
    roomsHeading: 'Vom ruhigen Arbeiten bis zur kompletten Agenten-Aufsicht',
    roomsSubheading:
      'Wechseln Sie nahtlos zwischen Arbeit, Team, Agenten-Aufsicht, ⌘K-Zentrale und Setup-Hub.',
    wbTeaserKicker: '4 spezialisierte Workbenches',
    wbTeaserHeading: 'Alle 4 Workbenches griffbereit — 1-Klick-Download & sofort offen',
    wbTeaserSubheading:
      'Copilot ist integriert; Coding, Research und Quant werden automatisch erkannt oder per 1-Klick geladen und sofort geöffnet.',
    wbExploreCta: 'Alle 4 Workbenches im Detail',
    botsTeaserKicker: 'Boss & Bots · Agenten-Aufsicht · Custos Mobile',
    botsTeaserHeading: 'Boss steuern, alle Agenten überwachen und mobil freigeben',
    botsTeaserSubheading:
      'Geben Sie Schneeeule Boss Ihr Ziel, nutzen Sie Fach-Bots pro Thema und bestätigen Sie per QR-Scan.',
    botsExploreCta: 'Boss & Bots kennenlernen',
    stepsKicker: 'In Minuten startklar',
    stepsHeading: 'In drei entspannten Schritten einziehen',
    steps: [
      {
        num: '01',
        title: 'Installieren und Copilot direkt öffnen',
        desc: 'In unter einer Minute lokal eingerichtet — ganz ohne Registrierung oder Cloud-Zwang.',
      },
      {
        num: '02',
        title: 'Vertraute KI-Modelle direkt verbinden',
        desc: 'Nutzen Sie Claude, OpenAI, Gemini oder Copilot direkt oder arbeiten Sie offline mit Ollama.',
      },
      {
        num: '03',
        title: 'Workbenches zuschalten und QR koppeln',
        desc: 'Aktivieren Sie Coding, Research oder Quant bei Bedarf und prüfen Sie Aufgaben mobil per QR.',
      },
    ],
  },
  closing: {
    pill: 'Kostenlos · Lokal gespeichert · Menschliche Freigabe',
    heading: 'Bereit für einen ruhigeren Arbeitsplatz mit Custos?',
    subheading:
      'Kostenlos herunterladen, privat auf Ihrer Festplatte speichern und bei jedem großen Schritt selbst entscheiden.',
    ctaPrimary: 'Custos kostenlos laden',
    ctaSecondary: 'Erste Schritte lesen',
  },
  faq: {
    kicker: 'Häufige Fragen',
    heading: 'Vier schnelle Antworten vor dem Einzug',
    items: [
      {
        q: 'Brauche ich Programmierkenntnisse für Custos?',
        a: 'Überhaupt nicht. Custos startet mit dem freundlichen Copilot-Raum für Alltag und Notizen; Spezial-Workbenches bleiben optional.',
      },
      {
        q: 'Welche KI-Modelle kann ich verbinden?',
        a: 'Verbinden Sie Ihre eigenen Zugänge für Claude, OpenAI, Gemini oder GitHub Copilot oder nutzen Sie lokale Modelle offline über Ollama.',
      },
      {
        q: 'Machen zusätzliche Workbenches meinen Laptop langsamer?',
        a: 'Nein. Sobald Sie eine Workbench schließen, wechseln alle zugehörigen Prozesse automatisch bei 0% CPU in den Ruhezustand.',
      },
      {
        q: 'Wie verbindet sich Custos Mobile mit dem Computer?',
        a: 'Scannen Sie einfach den verschlüsselten QR-Code auf Ihrem Bildschirm, um Fortschritte zu sehen und Freigaben mobil zu erteilen.',
      },
    ],
  },
  docsUi: {
    searchPlaceholder: 'Handbücher durchsuchen...',
    onThisPage: 'Auf dieser Seite',
    readMinutesSuffix: 'Min. Lesezeit',
    prevLabel: 'Zurück',
    nextLabel: 'Weiter',
    selectGuideLabel: 'Kapitel wählen',
    englishFallbackNote:
      'Die ausführlichen Produkthandbücher werden aktuell in englischer Referenzfassung angezeigt.',
  },
  changelogUi: {
    kicker: 'Produkt-Changelog',
    heading: 'Ruhige, stetige Verbesserungen für Ihr Custos-Zuhause',
    subheading:
      'Verfolgen Sie strukturierte Releases für Workbenches, Boss & Bots, Custos Mobile und lokale Effizienz.',
    allFilter: 'Alle Updates',
    filters: {
      workbenches: 'Workbenches',
      bots: 'Boss & Bots',
      mobile: 'Custos Mobile',
      performance: 'Performance & Themes',
    },
    howToUpdateHint:
      'Bereits installiert? Öffnen Sie Einstellungen > Nach Updates suchen, um lokal ohne Datenverlust zu aktualisieren.',
  },
  downloadUi: {
    kicker: 'Custos kostenlos laden',
    heading: 'Holen Sie Custos auf Computer und Smartphone',
    subheading:
      'In unter einer Minute mit startbereitem Copilot installiert; Spezial-Workbenches jederzeit zuschaltbar.',
    forYourDevice: 'Für Ihr Gerät',
    trustItems: [
      'Saubere Installation in unter 1 Minute',
      'Keine Registrierung oder Konto-Pflicht',
      'Deaktivieren löscht niemals persönliche Dateien',
    ],
    addonsKicker: 'Workbenches & Add-ons',
    addonsHeading: 'Nur Nötiges aktivieren — Inaktives ruht lautlos',
    searchPlaceholder: 'Coding, PDF, Ollama, Roter Panda suchen...',
    defaultBadge: 'Integriert',
    onDemandBadge: '1-Klick-Download',
    detailsCta: 'Details & Installation',
  },
  footer: {
    tagline: 'Ein ruhiges, aufgeräumtes lokales Zuhause für tägliche Arbeit und KI-Begleiter.',
    note: 'Entwickelt für ruhigen Fokus, lokale Privatsphäre und klare menschliche Freigabe.',
    copyright: 'Custos 2026 · Geschaffen für einen ruhigeren Arbeitsalltag.',
  },
};
