import type { Locale, TutorialKey } from '../routes';
import type { Topic } from './types';
import { words } from './labels';
import { setup, versions } from './commands';

export const scenarios: Partial<Record<TutorialKey, { commands: string[]; output: string }>> = {
  aiReview: {
    commands: ['git diff main...origin/review-demo'],
    output: '+++ b/src/debug.ts\n@@ -0,0 +1 @@\n+export const debug = true',
  },
  since: {
    commands: ['git range-diff --no-color old-base..reviewed new-base..current'],
    output: '1:  31c4812 = 1:  9c9a513 Set tax rate\n2:  9255c0b = 2:  d2e00cb Set currency\n-:  ------- > 3:  1c4d43e Correct currency',
  },
  cleanup: {
    commands: ['git branch -r --merged origin/main', 'git diff --stat origin/feat/cart main'],
    output: '  origin/HEAD -> origin/main\n  origin/fix/tax\n  origin/main',
  },
  conflicts: {
    commands: ['git merge origin/holiday', 'git diff --name-only --diff-filter=U', 'git merge --abort'],
    output: 'CONFLICT (content): Merge conflict in src/checkout.ts',
  },
  history: {
    commands: ['git bisect start v2-bad v1-good', "git bisect run git grep -q 'minNights = 1' HEAD -- src/rules.ts", 'git bisect reset'],
    output: '47be8688dce3de6d9bbbe1d8f1dcc8145c5e8393 is the first bad commit',
  },
};

const notificationHook = JSON.stringify({ hooks: { Notification: [{ hooks: [{
  type: 'command', command: `osascript -e 'display notification "Claude Code needs you"'`,
}] }] } }, null, 2);

export function lab(page: Topic, lang: Locale) {
  const w = words(lang);
  const scenario = page in scenarios ? scenarios[page as TutorialKey] : undefined;
  const commands = scenario ? [...setup, ...scenario.commands]
    : page === 'parallel' ? ['claude --worktree login'] : page === 'agents' ? versions : [];
  const samples: Partial<Record<Topic, string>> = {
    notify: notificationHook,
    parallel: 'app-login    task/login    3001\napp-tests    task/tests    3002\napp-docs     task/docs     3003',
    since: 'old-base → 31c4812 → 9255c0b (reviewed)\nnew-base → 9c9a513 → d2e00cb (rebased) → 1c4d43e (current)',
    aiReview: '− return nights >= 2\n+ return nights >= (weekend ? 2 : 1)\n\n' + w('weekday') + ' · 1 → true\n' + w('weekend') + ' · 1 → false · 2 → true',
    cleanup: '212eae1 ┬─ e8072dc  feat/cart\n        └─ 11f73bd  main (squash)',
    partial: 'git diff --cached\n-  return nights > 2\n+  return nights >= 2\n\ngit diff\n+  console.log(nights)',
    conflicts: 'return nights >= (holiday ? 3 : 2)\n\n' + w('ordinary') + ' · 1 → false · 2 → true\n' + w('holiday') + ' · 2 → false · 3 → true',
    history: '47be868  Change minimum stay\n- export const minNights = 1\n+ export const minNights = 2',
    worktrees: '/Projects/booking-web   11f73bd [main]\n/Projects/checkout-fix  11f73bd [fix/checkout]',
    recovery: '437a873  HEAD@{1} → recovered/checkout',
  };
  return { commands, scenario, sample: samples[page] };
}

export function outcomes(lang: Locale) {
  const w = words(lang);
  return [
    ['Soft', w('same'), w('prepared'), w('past')],
    ['Mixed', w('same'), w('empty'), w('past')],
    ['Revert', w('inverse'), w('empty'), w('new')],
    ['Amend', w('same'), w('empty'), w('replace')],
  ];
}

const auth = [
  ['GitHub', 'Use a signed-in gh session, browser sign-in if offered, or a token for the selected repositories with Pull requests (read/write) and Contents (read).', 'Usa una sesión de gh, el navegador si está disponible o un token para los repositorios seleccionados con Pull requests (lectura y escritura) y Contents (lectura).', 'Erabili gh saioa, nabigatzailea erabilgarri badago edo hautatutako biltegietarako tokena Pull requests (irakurri eta idatzi) eta Contents (irakurri) baimenekin.'],
  ['GitLab', 'Select the instance. Use glab, a compatible Git credential or a personal access token with api scope.', 'Elige la instancia. Usa glab, una credencial compatible de Git o un token personal con permiso api.', 'Aukeratu instantzia. Erabili glab, Git kredentzial bateragarria edo api baimena duen token pertsonala.'],
  ['Bitbucket Cloud', 'Enter your Atlassian email and a Bitbucket API token with the scopes listed in the dialog.', 'Introduce el correo de Atlassian y un token de API de Bitbucket con los permisos indicados en el diálogo.', 'Idatzi Atlassianeko helbide elektronikoa eta leihoan agertzen diren baimenak dituen Bitbucket API tokena.'],
  ['Bitbucket Data Center', 'Use the server URL and an HTTP access token issued there.', 'Usa la URL del servidor y un token de acceso HTTP emitido allí.', 'Erabili zerbitzariaren URLa eta han sortutako HTTP sarbide-tokena.'],
  ['Azure DevOps', 'Choose the organization and a personal token with Code (Read & write).', 'Elige la organización y un token personal con Code (Read & write).', 'Aukeratu erakundea eta Code (Read & write) baimena duen token pertsonala.'],
];

export const providers = (lang: Locale) => auth.map(row => [row[0], row[{ en: 1, es: 2, eu: 3 }[lang]]]);
