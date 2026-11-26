export function commandTerms(query: string): string[] {
  return query.trim().toLowerCase().split(/\s+/).filter(Boolean)
}

/** 命令面板匹配。纯数字按整段任务号匹配，297 命中 JINB-297，不会命中 1297 或 2970。 */
export function matchesCommandQuery(keywords: string, query: string): boolean {
  const terms = commandTerms(query)
  if (terms.length === 0) return true
  const hay = keywords.toLowerCase()
  return terms.every((term) => matchesTerm(hay, term))
}

/** 编号整段命中时排在前面，例如 297、jinb297、jinb-297 都对上 JINB-297。 */
export function commandQueryRank(keywords: string, query: string): number {
  const hay = keywords.toLowerCase()
  return commandTerms(query).reduce((score, term) => score + termRank(hay, term), 0)
}

function matchesTerm(hay: string, term: string): boolean {
  const pattern = numberPattern(term)
  return pattern ? pattern.test(hay) : hay.includes(term)
}

function termRank(hay: string, term: string): number {
  const compact = /^([a-z]+)(\d+)$/.exec(term)
  if (compact) return new RegExp(`(?:^|[^a-z0-9])${compact[1]}-?${compact[2]}(?![0-9])`).test(hay) ? 2 : 0
  if (/^\d+$/.test(term)) return new RegExp(`(?:^|[^a-z0-9])[a-z]+-${term}(?![0-9])`).test(hay) ? 2 : 0
  if (term.includes('-') && /[a-z]/.test(term) && /\d/.test(term) && hay.includes(term)) return 2
  return 0
}

function numberPattern(term: string): RegExp | null {
  const compact = /^([a-z]+)(\d+)$/.exec(term)
  if (compact) return new RegExp(`(?:^|[^a-z0-9])${compact[1]}-?${compact[2]}(?![0-9])`)
  if (/^\d+$/.test(term)) return new RegExp(`(?:^|[^0-9])${term}(?![0-9])`)
  return null
}
