import type { LookupPrefs } from '../../shared/types'
import { DEFAULT_LOOKUP_TIME } from '../../shared/lookup'
import { formatDate } from '../../shared/reportPeriod'

export { DEFAULT_LOOKUP_TIME }

const minutesOf = (hhmm: string) => {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim())
  if (!match) return null
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (hours > 23 || minutes > 59) return null
  return hours * 60 + minutes
}

/** 工作日、已到设定时间、并且今天还没跑过 */
export function lookupDue(now: Date, prefs: LookupPrefs | undefined): boolean {
  if (prefs?.enabled === false) return false
  const day = now.getDay()
  if (day === 0 || day === 6) return false
  if (prefs?.lastRun === formatDate(now)) return false
  const at = minutesOf(prefs?.time || DEFAULT_LOOKUP_TIME) ?? minutesOf(DEFAULT_LOOKUP_TIME)!
  return now.getHours() * 60 + now.getMinutes() >= at
}
