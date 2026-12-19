import type { Locale } from '../i18n/types';
import { PRODUCT_DOCS_EN_PART1 } from './productDocsEnPart1';
import { PRODUCT_DOCS_EN_PART2 } from './productDocsEnPart2';
import type {
  ProductDocChapter,
  ProductDocGuide,
  ProductDocsBundle,
  ProductDocTocItem,
} from './productDocsTypes';
import { PRODUCT_DOCS_VI_PART1, type RawProductDocGuide } from './productDocsViPart1';
import { PRODUCT_DOCS_VI_PART2 } from './productDocsViPart2';

const CHAPTER_DESCRIPTIONS_VI: Record<string, string> = {
  'getting-started':
    'Làm quen với triết lý yên tĩnh của Custos, cài đặt trong vài phút và nắm trọn bố cục 3 không gian làm việc.',
  workbenches:
    'Hướng dẫn thực hành từng bước cho 4 chủ đề chuyên sâu: Copilot, Coding, Research và Quant.',
  'team-and-safety':
    'Phối hợp nhịp nhàng cùng trợ lý trưởng Boss, các Bots chuyên trách, phòng họp nhóm và thẻ phê duyệt an toàn.',
  'mobile-companion':
    'Ghép đôi điện thoại bằng mã QR và theo dõi tiến độ, duyệt việc một chạm mọi lúc mọi nơi.',
  'extensions-and-care':
    'Mở rộng công cụ linh hoạt, giữ máy tính luôn mát mẻ tiết kiệm pin, quay clip sản phẩm và mẹo hằng ngày.',
};

const CHAPTER_DESCRIPTIONS_EN: Record<string, string> = {
  'getting-started':
    'Understand what makes Custos calm and trustworthy, set it up in minutes, and tour the three workspace rooms.',
  workbenches:
    'Practical everyday workflows across all four work topics: Copilot, Coding, Research, and Quant.',
  'team-and-safety':
    'Delegate multi-step goals to Boss and specialist Bots, collaborate in Group Rooms, and stay in charge of approvals.',
  'mobile-companion':
    'Pair your phone via QR code in seconds and review progress, approvals, diffs, and terminals on the go.',
  'extensions-and-care':
    'Toggle Workbenches safely, borrow cloud GPUs, keep your laptop quiet and cool, record clips, and browse FAQs.',
};

function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .replace(/[`*_~]/g, '')
    .replace(/[^a-z0-9\u00C0-\u024F\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-');
}

function cleanHeadingLabel(rawText: string): string {
  return rawText
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[`*_~]/g, '')
    .trim();
}

function extractTocFromMarkdown(markdown: string): ProductDocTocItem[] {
  const toc: ProductDocTocItem[] = [];
  const lines = markdown.split(/\r?\n/);
  let inCodeFence = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('```')) {
      inCodeFence = !inCodeFence;
      continue;
    }
    if (inCodeFence) continue;

    const heading = /^(#{2,3})\s+(.+)$/.exec(line);
    if (!heading) continue;

    const level = heading[1].length as 2 | 3;
    const rawText = heading[2].trim();
    const id = slugifyHeading(rawText.replace(/[`*_]/g, ''));
    const text = cleanHeadingLabel(rawText);
    if (id && text) {
      toc.push({ id, level, text });
    }
  }

  return toc;
}

function buildProductDocsBundle(
  rawGuides: RawProductDocGuide[],
  chapterDescriptions: Record<string, string>,
): ProductDocsBundle {
  const guides: ProductDocGuide[] = rawGuides.map((raw) => ({
    ...raw,
    toc: extractTocFromMarkdown(raw.markdown),
  }));

  const chapterMap = new Map<string, ProductDocChapter>();
  for (const guide of guides) {
    let chapter = chapterMap.get(guide.chapterId);
    if (!chapter) {
      chapter = {
        id: guide.chapterId,
        title: guide.chapterTitle,
        description: chapterDescriptions[guide.chapterId] ?? '',
        items: [],
      };
      chapterMap.set(guide.chapterId, chapter);
    }
    chapter.items.push({
      slug: guide.slug,
      title: guide.title,
      mascot: guide.mascot,
    });
  }

  return {
    chapters: Array.from(chapterMap.values()),
    guides,
  };
}

export const PRODUCT_DOCS_VI: ProductDocsBundle = buildProductDocsBundle(
  [...PRODUCT_DOCS_VI_PART1, ...PRODUCT_DOCS_VI_PART2],
  CHAPTER_DESCRIPTIONS_VI,
);

export const PRODUCT_DOCS_EN: ProductDocsBundle = buildProductDocsBundle(
  [...PRODUCT_DOCS_EN_PART1, ...PRODUCT_DOCS_EN_PART2],
  CHAPTER_DESCRIPTIONS_EN,
);

export function getProductDocs(locale: Locale): ProductDocsBundle {
  return locale === 'vi' ? PRODUCT_DOCS_VI : PRODUCT_DOCS_EN;
}
