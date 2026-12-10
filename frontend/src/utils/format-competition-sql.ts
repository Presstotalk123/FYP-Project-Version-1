// Add clause breaks without parsing/rebuilding SQL expressions. Quoted values,
// identifiers and comments are kept intact, including SQL words inside them.
const clause = String.raw`\b(?:WITH|SELECT|FROM|(?:(?:LEFT|RIGHT|FULL)(?:\s+OUTER)?|INNER|CROSS)\s+JOIN|JOIN|ON|WHERE|GROUP\s+BY|HAVING|ORDER\s+BY|LIMIT|OFFSET|UNION(?:\s+ALL)?|INTERSECT|EXCEPT)(?![\w$])`;
const isClause = new RegExp(`^(?:${clause})$`, 'i');
const tokens = new RegExp(String.raw`--[^\r\n]*|\/\*[\s\S]*?\*\/|'(?:''|[^'])*'|"(?:""|[^"])*"|` + '`(?:``|[^`])*`' + String.raw`|\[(?:\]\]|[^\]])*\]|${clause}|[\w$]+|[^]`, 'gi');

export function formatCompetitionSql(sql: string): string {
  let result = '';
  let depth = 0;
  for (const token of sql.trim().match(tokens) ?? []) {
    if (isClause.test(token)) {
      result = result.replace(/[ \t]+$/, '');
      if (result && !result.endsWith('\n')) result += '\n';
      result += '  '.repeat(depth + (token.toUpperCase() === 'ON' ? 1 : 0));
    }
    result += token;
    if (token === '(') depth++;
    else if (token === ')') depth = Math.max(0, depth - 1);
  }
  return result;
}
