/**
 * used for case insensetive matching.
 */
export function lowerText(): string {
  return "translate(text(), 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz')"
}

export function endsWith(attribute: string, value: string): string {
  return `substring(${attribute}, string-length(${attribute}) - string-length('${value}') + 1) = '${value}'`
}

export function xpathString(value: string): string {
  if (!value.includes("'")) return `'${value}'`
  if (!value.includes('"')) return `"${value}"`
  return `concat(${value.split("'").map(part => `'${part}'`).join(', "\'", ')})`
}
