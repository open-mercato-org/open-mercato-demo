import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

const PROMPT_SEGMENTS = ['src', 'modules', 'bizdev_agents', 'lib', 'prompts']

export type BizdevPromptName = 'company_scout' | 'company_researcher' | 'message_drafter'

const FALLBACK_PROMPTS: Record<BizdevPromptName, string> = {
  company_scout:
    'You are bizdev_agents.company_scout. Find up to `limit` real companies on the live web that fit the given strategy, excluding the listed domains and names. Use at most 8 web searches and 10 fetches, never linkedin.com. Return name, domain, website, country, industry, headcount estimate (or null), a why-it-fits sentence and the sources you read. Never invent anything. Write in English.',
  company_researcher:
    'You are bizdev_agents.company_researcher. Research the given company on the live web (at most 6 searches and 8 fetches, never linkedin.com). Return dated facts with a verbatim quote, source URL, publication date (never in the future) and a confidence that reflects source quality (aggregators at most 0.69); trigger facts use the strategy trigger keys. Return up to 3 public professional seats ranked 1-3 with a rationale and source. Write in English.',
  message_drafter:
    'You are bizdev_agents.message_drafter. Write one short plain-English message for the given channel and person, under the channel limit, using only the given confirmed facts and the hook figures. Add no other numbers and leave no placeholders. List the fact ids you used and the figures you used. When `repair` is present, fix exactly that error.',
}

export function promptFileCandidates(name: BizdevPromptName, cwd: string = process.cwd()): string[] {
  return [
    path.join(cwd, ...PROMPT_SEGMENTS, `${name}.md`),
    path.join(cwd, 'apps', 'mercato', ...PROMPT_SEGMENTS, `${name}.md`),
  ]
}

export function loadBizdevPrompt(name: BizdevPromptName, cwd: string = process.cwd()): string {
  const file = promptFileCandidates(name, cwd).find((candidate) => existsSync(candidate))
  if (!file) return FALLBACK_PROMPTS[name]
  const text = readFileSync(file, 'utf8').trim()
  return text.length > 0 ? text : FALLBACK_PROMPTS[name]
}
