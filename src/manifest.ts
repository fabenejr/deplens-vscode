import { parseTree, type Node } from 'jsonc-parser'

export interface Declaration {
  /** The key in package.json, which differs from `name` for an alias. */
  key: string
  name: string
  /** Offsets of the key, quotes included. */
  start: number
  end: number
}

const SECTIONS = new Set(['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'])

/** Every dependency declared in the text of a package.json. */
export function declarations(text: string): Declaration[] {
  const found: Declaration[] = []
  for (const section of properties(parseTree(text))) {
    if (!SECTIONS.has(section.key.value as string)) continue
    for (const { key, value } of properties(section.value)) {
      const alias = typeof value?.value === 'string' ? /^npm:(@?[^@]+)/.exec(value.value) : null
      found.push({
        key: key.value as string,
        name: alias?.[1] ?? (key.value as string),
        start: key.offset,
        end: key.offset + key.length,
      })
    }
  }
  return found
}

function properties(object: Node | undefined): { key: Node; value: Node | undefined }[] {
  if (object?.type !== 'object') return []
  return (object.children ?? []).flatMap((property) => {
    const [key, value] = property.children ?? []
    return key ? [{ key, value }] : []
  })
}
