import type { Lang } from '../i18n/ui';

/**
 * The "Building" section of the homepage. Edit this list to change what the
 * page says you are working on. Nothing else needs to be touched.
 */
export interface Project {
  name: string;
  url: string;
  /** Shown next to the name, e.g. "2025". */
  since: string;
  blurb: Record<Lang, string>;
}

export const projects: Project[] = [
  {
    name: 'treg',
    url: 'https://treg.to',
    since: '2026',
    blurb: {
      en: 'Thousands of external APIs, one place for agents to find and call them. Describe the task; treg finds the tool.',
      zh: '几千个外部 API，agent 在一处就能找到和调用。描述任务，treg 帮你找到工具。',
    },
  },
  {
    name: 'superdesign',
    url: 'https://superdesign.dev',
    since: '2026',
    blurb: {
      en: 'An AI product design agent. Describe an interface; get something you can actually ship.',
      zh: 'AI 产品设计 Agent。描述一个界面，拿到可以真正落地的东西。',
    },
  },
];
