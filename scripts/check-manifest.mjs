// Static packaging checks run by `npm run check` and CI. No dependencies.
import { access, readFile, stat } from 'node:fs/promises'
import { constants } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const problems = []
const note = (message) => problems.push(message)

async function read(path) {
  return readFile(join(root, path), 'utf8')
}

async function mustExist(path) {
  try {
    await access(join(root, path), constants.R_OK)
    return true
  } catch {
    note(`missing required file: ${path}`)
    return false
  }
}

let pkg
try {
  pkg = JSON.parse(await read('package.json'))
} catch (error) {
  console.error(`invalid package.json: ${error.message}`)
  process.exit(1)
}

if (pkg.name !== 'dsh-conversation-kit') note('package.json name must be dsh-conversation-kit')
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(pkg.version ?? '')) note('package.json has no valid semver version')
if (pkg.type !== 'module') note('package.json must be an ESM package (type: module)')
if (!pkg.engines?.dsh) note('engines.dsh is required')
if (pkg.license !== 'MIT') note('license must be MIT')
if (pkg.dependencies && Object.keys(pkg.dependencies).length > 0) note('runtime dependencies must stay empty')
if (pkg.dsh?.client?.platform !== 'web') note('dsh.client.platform must be web')
if (pkg.dsh?.client?.immediately !== true) note('dsh.client.immediately should be true so the visibility wrapper installs before Chat builders')
if (!Array.isArray(pkg.dsh?.client?.inject) || pkg.dsh.client.inject.length === 0) note('dsh.client.inject must order the Client dependencies')
if (!pkg.dsh?.bundle?.patch) note('dsh.bundle.patch is required')
if (!Array.isArray(pkg.files)) note('files array is required')

const requiredFiles = [
  'index.js', 'client.js', 'cordis.patch.yml', 'icon.svg', 'LICENSE', 'README.md', 'README.en.md', 'README.zh.md',
  'CHANGELOG.md', 'SECURITY.md', 'NOTICE.md', 'docs/DETAIL.md', 'docs/DETAIL.en.md', 'docs/DETAIL.zh.md', 'docs/preview.svg', 'docs/preview.zh.svg',
  'locale/en.json', 'locale/zh.json',
]
for (const path of requiredFiles) {
  if (!(await mustExist(path))) continue
  if (Array.isArray(pkg.files) && !pkg.files.some((pattern) => pattern === path || path.startsWith(`${pattern}/`) || (pattern.includes('*') && path.startsWith(pattern.split('*')[0])))) {
    note(`package.json files must include ${path}`)
  }
}

const requiredExports = { '.': './index.js', './client': './client.js', './icon': './icon.svg', './package.json': './package.json' }
for (const [name, target] of Object.entries(requiredExports)) {
  if (pkg.exports?.[name] !== target) note(`exports[${JSON.stringify(name)}] should be ${target}`)
}
if (pkg.exports?.['./locale/*.json'] !== './locale/*.json') note('exports must expose ./locale/*.json')

for (const lang of ['en', 'zh']) {
  try {
    const locale = JSON.parse(await read(`locale/${lang}.json`))
    for (const field of ['title', 'description', 'detail']) {
      if (typeof locale?.meta?.[field] !== 'string' || locale.meta[field].trim() === '') note(`locale/${lang}.json meta.${field} is required`)
    }
    if (locale?.meta?.detail) {
      const detail = locale.meta.detail
      if (!/^docs\/DETAIL(?:\.(?:en|zh))?\.md$/.test(detail)) note(`locale/${lang}.json meta.detail must point to a docs/DETAIL*.md file`)
      else {
        const text = (await read(detail)).trim()
        const lines = text.split(/\r?\n/).filter((line) => line.trim() !== '')
        if (lines.length !== 1) note(`${detail} must contain exactly one image line (found ${lines.length} nonempty lines)`)
        const match = /^!\[([^\]]+)\]\(([^)]+)\)$/.exec(lines[0] ?? '')
        if (!match) note(`${detail} must be one Markdown image line`)
        else if (!/^preview(?:\.[a-z]{2})?\.svg$/.test(match[2]) || match[1].trim().length === 0) note(`${detail} image/label is invalid`)
      }
    }
  } catch (error) {
    note(`locale/${lang}.json: ${error.message}`)
  }
}

for (const [file, expected] of [['icon.svg', { width: 36, height: 36 }], ['docs/preview.svg', { width: 640, height: 300 }], ['docs/preview.zh.svg', { width: 640, height: 300 }]]) {
  if (!(await mustExist(file))) continue
  const info = await stat(join(root, file))
  if (info.size > 256 * 1024) note(`${file} is larger than 256 KiB`)
  const svg = await read(file)
  if (!/^<svg\b[^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/i.test(svg.trim())) note(`${file} must be a self-contained SVG with xmlns`)
  for (const attr of Object.entries(expected)) {
    if (!new RegExp(`\\b${attr[0]}="${attr[1]}"`).test(svg)) note(`${file} must declare ${attr[0]}="${attr[1]}"`)
  }
  const forbidden = [['<script', '<script>'], ['<foreignObject', '<foreignObject>'], ['<style', '<style>'], ['<text', '<text>'], ['<image', '<image>'], ['<animate', 'SMIL animation'], ['onload=', 'event handler']]
  for (const [needle, label] of forbidden) {
    if (svg.toLowerCase().includes(needle.toLowerCase())) note(`${file} must not contain ${label}`)
  }
}

try {
  const patch = await read(pkg.dsh.bundle.patch)
  if (!patch.includes(pkg.name)) note('cordis.patch.yml must insert the package name')
  if (!patch.includes('conversation-kit')) note('cordis.patch.yml must define the conversation-kit row')
} catch (error) {
  note(`cordis.patch.yml: ${error.message}`)
}

for (const codeFile of ['index.js', 'client.js', 'src/host/edit.js', 'src/host/trash.js', 'src/host/paths.js', 'src/host/config.js', 'src/host/errors.js', 'scripts/check-manifest.mjs']) {
  if (await mustExist(codeFile)) {
    const text = await read(codeFile)
    if (codeFile.startsWith('src/host/') || codeFile === 'index.js') {
      if (/from ['"](?:@deepseek-ai\/|react)/.test(text)) note(`${codeFile} must not have runtime imports beyond Node built-ins/local modules`)
      if (/from ['"]node:/.test(text)) {
        const imported = [...text.matchAll(/from ['"](node:[^'"]+)['"]/g)].map((match) => match[1])
        for (const specifier of imported) {
          try { await import(specifier) } catch { note(`${codeFile} imports unknown Node built-in ${specifier}`) }
        }
      }
    }
  }
}

if (problems.length > 0) {
  console.error(`Manifest check failed (${problems.length}):`)
  for (const problem of problems) console.error(` - ${problem}`)
  process.exit(1)
}
console.log('Manifest check passed: package metadata, locales, single-image details and artwork are consistent.')
