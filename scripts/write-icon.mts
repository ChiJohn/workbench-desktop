import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { iconIco, renderAppIcon } from '../src/core/appIcon.ts'

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'build', 'icon.ico')
mkdirSync(dirname(out), { recursive: true })
writeFileSync(out, iconIco(renderAppIcon(256, 'bright')))
