/**
 * Write the nine example arguments under examples/designs/.
 * They can be submitted to show_code_map verbatim from the repository root.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { EXAMPLES } from '../test/fixtures/diagrams.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dir = path.join(root, 'examples', 'designs')
fs.mkdirSync(dir, { recursive: true })
let n = 0
for (const [type, args] of Object.entries(EXAMPLES)) {
  const name = String(++n).padStart(2, '0') + '-' + type + '.json'
  fs.writeFileSync(path.join(dir, name), JSON.stringify(args, null, 2) + '\n', 'utf8')
  console.log(name + ' · ' + args.title)
}
console.log(n + ' example diagrams written to ' + path.relative(root, dir))
