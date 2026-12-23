import type { Locale, TutorialKey } from '../routes';

export interface Exercise {
  prompt: string;
  // Each row opens independently so two outcomes can be compared without JS.
  rows: [label: string, answer: string][];
  before: string;
  after: string;
}

export interface Lesson extends Exercise {
  alt: string;
  title: string;
  description: string;
  question: string;
  answer: string;
  steps: [heading: string, body: string][];
  faq: [question: string, answer: string][];
  cta: string;
}

export type Tutorial = {
  icon: string;
  commands: string[];
  docs: string[];
  related: Topic[];
  copy: Record<Locale, Lesson>;
};

export type Topic = TutorialKey | 'agents' | 'worktrees' | 'recovery';
