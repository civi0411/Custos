export type MascotAccent = 'sky' | 'mint' | 'lavender' | 'amber' | 'peach';

export interface ProductDocTocItem {
  id: string;
  level: 2 | 3;
  text: string;
}

export interface ProductDocGuide {
  slug: string;
  chapterId: string;
  chapterTitle: string;
  title: string;
  summary: string;
  mascot: string;
  accent: MascotAccent;
  readMinutes: number;
  toc: ProductDocTocItem[];
  markdown: string;
}

export interface ProductDocChapter {
  id: string;
  title: string;
  description: string;
  items: {
    slug: string;
    title: string;
    mascot: string;
  }[];
}

export interface ProductDocsBundle {
  chapters: ProductDocChapter[];
  guides: ProductDocGuide[];
}
