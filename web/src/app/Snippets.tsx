import { Code, CopyButton } from '../components/ui'
import { useState } from 'react'

// Code snippets for calling a function, in the languages the dashboard offers.

export type Lang = 'curl' | 'js' | 'python'
const LANGS: Array<[Lang, string]> = [
  ['curl', 'cURL'],
  ['js', 'JavaScript'],
  ['python', 'Python'],
]

/** `test`: add the X-Ark3-Test header, which lets the group's key call a function before it's published. */
export function functionSnippet(lang: Lang, url: string, payload: Record<string, string>, test = false) {
  const json = JSON.stringify(payload)
  if (lang === 'curl')
    return `curl -X POST ${url} \\\n  -H "Authorization: Bearer $ARK3_KEY" \\\n  -H "Content-Type: application/json" \\${test ? '\n  -H "X-Ark3-Test: true" \\' : ''}\n  -d '${json}'`
  if (lang === 'js')
    return `const res = await fetch('${url}', {\n  method: 'POST',\n  headers: {\n    Authorization: \`Bearer \${process.env.ARK3_KEY}\`,\n    'Content-Type': 'application/json',${test ? "\n    'X-Ark3-Test': 'true', // remove after publishing" : ''}\n  },\n  body: JSON.stringify(${json}),\n})\nconst { data, meta } = await res.json()`
  return `import os, requests\n\nres = requests.post(\n    "${url}",\n    headers={\n        "Authorization": f"Bearer {os.environ['ARK3_KEY']}",${test ? '\n        "X-Ark3-Test": "true",  # remove after publishing' : ''}\n    },\n    json=${json},\n    timeout=10,\n)\ndata = res.json()["data"]`
}

/** Language tabs, a copy button and the snippet. */
export function SnippetBlock({ url, payload, test = false }: { url: string; payload: Record<string, string>; test?: boolean }) {
  const [lang, setLang] = useState<Lang>('curl')
  const code = functionSnippet(lang, url, payload, test)
  return (
    <div>
      <div className="flex items-end justify-between gap-2 border-b border-line">
        <div className="flex gap-1" role="tablist">
          {LANGS.map(([id, label]) => (
            <button
              key={id}
              role="tab"
              aria-selected={lang === id}
              onClick={() => setLang(id)}
              className={`-mb-px border-b-2 px-3 py-2 text-sm ${lang === id ? 'border-accent text-ink' : 'border-transparent text-ink-3 hover:text-ink'}`}
            >
              {label}
            </button>
          ))}
        </div>
        <CopyButton text={code} />
      </div>
      <div className="mt-3">
        <Code>{code}</Code>
      </div>
    </div>
  )
}
