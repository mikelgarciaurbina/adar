import type { Locale, TutorialKey, ProductKey } from '../routes';
export type Destination = TutorialKey | ProductKey | 'roadmap' | 'design' | 'worktrees' | 'agents';

export interface ProductCopy {
  title: string;
  description: string;
  heading: string;
  answer: string;
  caption: string;
  highlights: [label: string, value: string][];
  tableTitle: string;
  columns: [string, string, string];
  rows: [name: string, value: string, detail: string][];
  detailTitle: string;
  sections: [heading: string, body: string, guide: Destination][];
  faq: [question: string, answer: string][];
  cta: string;
}

export type Translations = Record<Locale, ProductCopy>;
