// 外の部品を、1 ファイルずつに束ねて web/vendor/ に置く。
// 部品の版を上げたときだけ動かす（npm run vendor）。できたファイルはリポジトリに入れる。
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { readFileSync, writeFileSync } from 'node:fs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const version = (name) => JSON.parse(readFileSync(join(root, 'node_modules', name, 'package.json'), 'utf8'))

const bundles = [
  { entry: 'core.js', packages: ['yaml', 'markdown-it', 'entities', 'linkify-it', 'mdurl', 'punycode.js', 'uc.micro'] },
  {
    entry: 'editor.js',
    packages: [
      '@codemirror/state', '@codemirror/view', '@codemirror/language', '@codemirror/commands',
      '@codemirror/lang-markdown', '@codemirror/autocomplete', '@codemirror/search',
      '@codemirror/lang-html', '@codemirror/lang-css', '@codemirror/lang-javascript', '@codemirror/lint',
      '@lezer/common', '@lezer/highlight', '@lezer/lr', '@lezer/markdown', '@lezer/html', '@lezer/css', '@lezer/javascript',
      'style-mod', 'w3c-keyname', 'crelt', '@marijn/find-cluster-break',
    ],
  },
]

const notices = []
for (const b of bundles) {
  const lines = []
  for (const name of b.packages) {
    try {
      const p = version(name)
      lines.push(`${name} ${p.version} (${p.license})`)
    } catch { /* 入っていない部品は書かない */ }
  }
  await build({
    entryPoints: [join(root, 'tools/vendor-entries', b.entry)],
    outfile: join(root, 'web/vendor', b.entry),
    bundle: true,
    format: 'esm',
    target: ['safari16'],
    minify: true,
    legalComments: 'none',
    banner: { js: `/* mygarden が同梱する外の部品。中身と版は web/vendor/NOTICE.md。作り直しは npm run vendor */` },
  })
  notices.push(`## ${b.entry}\n\n` + lines.map((l) => `- ${l}`).join('\n'))
  console.log('束ねた:', b.entry)
}
writeFileSync(
  join(root, 'web/vendor/NOTICE.md'),
  `# 同梱している外の部品\n\n\`npm run vendor\` が書く。手で直さない。ライセンスの全文は、各部品の配布元にある。\n\n${notices.join('\n\n')}\n`,
)
