// Bumps the patch version in package.json (and package-lock.json) — run by the git pre-commit hook.
// Skip with: SKIP_VERSION_BUMP=1 git commit ...
import { readFileSync, writeFileSync, existsSync } from 'node:fs'

const read = (f) => JSON.parse(readFileSync(f, 'utf8'))
const write = (f, data) => writeFileSync(f, JSON.stringify(data, null, 2) + '\n')

const pkg = read('package.json')
const [major, minor, patch] = pkg.version.split('.').map(Number)
const next = `${major}.${minor}.${patch + 1}`
pkg.version = next
write('package.json', pkg)

if (existsSync('package-lock.json')) {
  const lock = read('package-lock.json')
  lock.version = next
  if (lock.packages?.['']) lock.packages[''].version = next
  write('package-lock.json', lock)
}

console.log(`Version bumped: ${major}.${minor}.${patch} -> ${next}`)
