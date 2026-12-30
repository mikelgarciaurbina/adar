/** What an agent's terminal says of itself. */
export interface AgentTitle {
  title: string
  /** 'claude', 'codex', 'gemini', 'grok'… */
  agent: string | null
  /** The names of the folder it runs in and of its project: some agents repeat them. */
  folders: string[]
  /** What it is called without a task: its launcher, its program, its command. */
  own: (string | undefined)[]
  command?: string
}

/** What agents call their terminal before they have a task to name. */
const AGENT_TITLES = new Set(['claude code', 'claude', 'codex', 'openai codex', 'gemini cli', 'grok', 'ready', 'working…', 'action required'])

/** Gemini CLI: "✦  Fix the form (landing)". Grok: "⠋ - Thinking - Fix the form - grok", the activity only while it works. */
function ownWords({ title, agent }: AgentTitle): string {
  if (agent === 'gemini') return title.replace(/\s\([^()]*\)\s*$/, '')
  if (agent !== 'grok') return title
  const parts = title.split(' - ').filter((p) => p !== 'grok' && !/^⚠/u.test(p))
  return (/^[\u2801-\u28ff]$/.test(parts[0] ?? '') ? parts.slice(2) : parts).join(' - ')
}

/**
 * An agent's own words for its task, from the title it gives its terminal ("✳ Fix the login form" → "Fix the login
 * form": the mark in front says it is working, which the dot already does); '' while the title only names the program.
 * Codex adds its folder and, while it waits, "Action Required" ("[ ! ] Action Required | Fix the login form | landing"):
 * those are left out too.
 */
export function agentTask(info: AgentTitle): string {
  const folders = new Set(info.folders.map((f) => f.toLowerCase()))
  const task = ownWords(info)
    .replace(/^(?:[\p{S}\p{P}]\s+)+/u, '')
    .split(' | ')
    .map((part) => part.trim())
    .filter((part) => part && !folders.has(part.toLowerCase()) && !/^action required$/i.test(part))
    .join(' | ')
  const low = task.toLowerCase()
  if (!task || AGENT_TITLES.has(low)) return ''
  if (info.own.some((own) => own && own.toLowerCase() === low)) return ''
  // A shell's own title for what it runs is the command again, perhaps cut short.
  if (info.command && info.command.toLowerCase().startsWith(low.replace(/(\.{3}|…)$/, ''))) return ''
  return task
}
