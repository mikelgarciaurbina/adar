// Shared by the static site and the Pages Function, without a dependency on Astro.
export const LOCALES = ['en', 'es', 'eu'] as const;
export type Locale = (typeof LOCALES)[number];
export const PLATFORMS = ['linux', 'mac', 'win'] as const;
export type Platform = (typeof PLATFORMS)[number];
export const GUIDE_KEYS = ['freeGit', 'alternatives', 'githubDesktop', 'sourcetree', 'comparison', 'worktrees', 'recovery', ...PLATFORMS] as const;
export type GuideKey = (typeof GUIDE_KEYS)[number];
export const TUTORIAL_KEYS = ['terminals', 'notify', 'parallel', 'aiReview', 'since', 'cleanup', 'inbox', 'partial', 'undo', 'conflicts', 'history'] as const;
export type TutorialKey = (typeof TUTORIAL_KEYS)[number];
export const PRODUCT_KEYS = ['pricing', 'features', 'security', 'about'] as const;
export type ProductKey = (typeof PRODUCT_KEYS)[number];
export function isProduct(key: Edition): key is ProductKey {
  return PRODUCT_KEYS.some(page => page === key);
}
export const EDITIONS = [...PRODUCT_KEYS, ...GUIDE_KEYS, ...TUTORIAL_KEYS, 'agents', 'library'] as const;
export type Edition = (typeof EDITIONS)[number];
export function isTutorial(key: Edition): key is TutorialKey {
  return TUTORIAL_KEYS.some(page => page === key);
}
export type PageKey = 'home' | 'mobile' | 'roadmap' | 'design' | 'privacy' | Edition;
export const ROUTES: Record<PageKey, Record<Locale, string>> = {
  home: { en: '', es: 'es', eu: 'eu' },
  mobile: { en: 'mobile', es: 'es/movil', eu: 'eu/mugikorra' },
  pricing: { en: 'pricing', es: 'es/precios', eu: 'eu/prezioak' },
  features: { en: 'features', es: 'es/funcionalidades', eu: 'eu/ezaugarriak' },
  security: { en: 'security', es: 'es/seguridad', eu: 'eu/segurtasuna' },
  about: { en: 'about', es: 'es/sobre-adar', eu: 'eu/adarri-buruz' },
  library: { en: 'guides', es: 'es/guias', eu: 'eu/gidak' },
  terminals: { en: 'terminal-for-claude-code', es: 'es/terminal-para-claude-code', eu: 'eu/claude-coderako-terminala' },
  notify: { en: 'claude-code-notifications', es: 'es/avisos-de-claude-code', eu: 'eu/claude-code-jakinarazpenak' },
  parallel: { en: 'run-multiple-claude-code-sessions', es: 'es/varias-sesiones-claude-code', eu: 'eu/claude-code-saioak-paraleloan' },
  aiReview: { en: 'review-ai-generated-code', es: 'es/revisar-codigo-generado-por-ia', eu: 'eu/aak-sortutako-kodea-berrikusi' },
  since: { en: 'review-changes-since-last-review', es: 'es/cambios-desde-ultima-revision', eu: 'eu/azken-berrikuspenetik-aldatutakoak' },
  cleanup: { en: 'delete-merged-git-branches', es: 'es/eliminar-ramas-git-fusionadas', eu: 'eu/bateratutako-git-adarrak-ezabatu' },
  inbox: { en: 'manage-pull-requests-multiple-repositories', es: 'es/pull-requests-varios-repositorios', eu: 'eu/hainbat-biltegiko-pull-requestak' },
  partial: { en: 'commit-part-of-a-file', es: 'es/commit-parcial-de-un-archivo', eu: 'eu/fitxategi-zati-baten-commita' },
  undo: { en: 'undo-git-commit-without-losing-changes', es: 'es/deshacer-commit-sin-perder-cambios', eu: 'eu/commita-desegin-aldaketak-galdu-gabe' },
  conflicts: { en: 'resolve-git-merge-conflicts', es: 'es/resolver-conflictos-git', eu: 'eu/git-gatazkak-konpondu' },
  history: { en: 'find-commit-that-introduced-change', es: 'es/encontrar-commit-que-introdujo-cambio', eu: 'eu/aldaketa-egin-zuen-commita-aurkitu' },
  agents: { en: 'agents', es: 'es/agentes', eu: 'eu/agenteak' },
  linux: { en: 'git-gui-for-linux', es: 'es/interfaz-git-para-linux', eu: 'eu/git-interfazea-linuxerako' },
  mac: { en: 'git-client-for-mac', es: 'es/cliente-git-para-mac', eu: 'eu/git-bezeroa-macerako' },
  win: { en: 'git-gui-for-windows', es: 'es/interfaz-git-para-windows', eu: 'eu/git-interfazea-windowserako' },
  alternatives: { en: 'git-client-alternatives', es: 'es/alternativas-clientes-git', eu: 'eu/git-bezeroen-alternatibak' },
  githubDesktop: { en: 'github-desktop-alternative', es: 'es/alternativa-a-github-desktop', eu: 'eu/github-desktopen-alternatiba' },
  sourcetree: { en: 'sourcetree-alternative', es: 'es/alternativa-a-sourcetree', eu: 'eu/sourcetreeren-alternatiba' },
  freeGit: { en: 'free-git-client', es: 'es/cliente-git-gratis', eu: 'eu/doako-git-bezeroa' },
  comparison: { en: 'gitkraken-alternative', es: 'es/alternativa-a-gitkraken', eu: 'eu/gitkrakenen-alternatiba' },
  worktrees: { en: 'git-worktrees', es: 'es/worktrees-de-git', eu: 'eu/git-worktreeak' },
  recovery: { en: 'recover-lost-commits', es: 'es/recuperar-commits-perdidos', eu: 'eu/berreskuratu-galdutako-commitak' },
  roadmap: { en: 'roadmap', es: 'es/hoja-de-ruta', eu: 'eu/bide-orria' },
  design: { en: 'design', es: 'es/diseno', eu: 'eu/diseinua' },
  privacy: { en: 'privacy', es: 'es/privacidad', eu: 'eu/pribatutasuna' },
};

export const MOVED: Record<string, string> = {
  'claude-code-and-codex': ROUTES.agents.en, 'es/claude-code-y-codex': ROUTES.agents.es, 'eu/claude-code-eta-codex': ROUTES.agents.eu,
};
