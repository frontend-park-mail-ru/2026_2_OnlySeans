const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

// Read literal declarations without executing application code.
function literal(node) {
  if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) return literal(node.expression);
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isNumericLiteral(node)) return Number(node.text);
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (node.kind === ts.SyntaxKind.NullKeyword) return null;
  if (node.kind === ts.SyntaxKind.RegularExpressionLiteral) return node.getText();
  if (ts.isArrayLiteralExpression(node)) return node.elements.map(literal);
  if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression))
    return node.getText();
  if (
    ts.isNewExpression(node) &&
    ['Set', 'Map'].includes(node.expression.getText()) &&
    node.arguments?.length === 1
  )
    return literal(node.arguments[0]);
  if (ts.isObjectLiteralExpression(node)) {
    return Object.fromEntries(
      node.properties.map((p) => {
        if (!ts.isPropertyAssignment(p)) throw new Error('computed property');
        return [p.name.text ?? p.name.getText(), literal(p.initializer)];
      }),
    );
  }
  throw new Error('computed value');
}

module.exports = function productCatalog() {
  const root = path.join(__dirname, '..');
  const rows = [];
  for (const file of fs.readdirSync(path.join(root, 'src'), { recursive: true }).sort()) {
    const relative = file.split(path.sep).join('/');
    if (
      !relative.endsWith('.ts') ||
      relative.startsWith('onlineconf/') ||
      relative.endsWith('.d.ts')
    )
      continue;
    const src = ts.createSourceFile(
      relative,
      fs.readFileSync(path.join(root, 'src', file), 'utf8'),
      ts.ScriptTarget.Latest,
      true,
    );
    for (const statement of src.statements) {
      if (
        !ts.isVariableStatement(statement) ||
        !(statement.declarationList.flags & ts.NodeFlags.Const)
      )
        continue;
      for (const decl of statement.declarationList.declarations) {
        if (!decl.initializer || !ts.isIdentifier(decl.name)) continue;
        try {
          const value = literal(decl.initializer);
          const line = src.getLineAndCharacterOfPosition(decl.getStart()).line + 1;
          rows.push({
            scope: 'frontend',
            key: decl.name.text,
            value,
            group: 'TypeScript',
            source: `src/${relative}:${line}`,
          });
        } catch {
          /* Values computed at runtime have no static default here. */
        }
      }
    }
  }
  return rows;
};
