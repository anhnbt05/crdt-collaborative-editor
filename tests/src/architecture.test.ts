import { readdirSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../', import.meta.url));
const client = resolve(root, 'client/src');
const components = resolve(client, 'components');
const ui = resolve(components, 'ui');

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = resolve(directory, entry.name);
    return entry.isDirectory() ? sourceFiles(path) : /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

function parse(path: string) {
  return ts.createSourceFile(
    path,
    readFileSync(path, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
}

function imports(path: string): string[] {
  return parse(path)
    .statements.filter(ts.isImportDeclaration)
    .map((node) => (node.moduleSpecifier as ts.StringLiteral).text);
}

it('presentation composes the shared button and dialog boundaries without doing HTTP work', () => {
  const failures: string[] = [];
  for (const path of sourceFiles(components)) {
    const source = parse(path);
    const visit = (node: ts.Node) => {
      const location = relative(root, path);
      if (
        (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
        node.tagName.getText(source) === 'button' &&
        path !== resolve(ui, 'Button.tsx')
      ) {
        failures.push(`${location}: native button outside the shared primitive`);
      }
      if (ts.isCallExpression(node)) {
        const name = node.expression.getText(source);
        if (name === 'fetch' || name === 'window.fetch' || name === 'globalThis.fetch')
          failures.push(`${location}: HTTP request in a view`);
        if (name === 'createPortal' && path !== resolve(ui, 'Dialog.tsx'))
          failures.push(`${location}: modal portal outside Dialog`);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  expect(failures).toEqual([]);
});

it('generic UI primitives and feature controllers do not import view components', () => {
  const failures: string[] = [];
  for (const directory of [ui, resolve(client, 'hooks'), resolve(client, 'history'), resolve(client, 'admin')]) {
    for (const path of sourceFiles(directory)) {
      for (const module of imports(path).filter((name) => name.startsWith('.'))) {
        const target = resolve(dirname(path), module);
        if (directory === ui ? relative(ui, target).startsWith('..') : !relative(components, target).startsWith('..')) {
          failures.push(`${relative(root, path)} imports ${module}`);
        }
      }
    }
  }
  expect(failures).toEqual([]);
});

it('application services depend on storage contracts and domain errors rather than file or HTTP adapters', () => {
  const history = imports(resolve(root, 'server/src/versionHistory.ts'));
  const admin = imports(resolve(root, 'server/src/documentAdmin.ts'));
  for (const modules of [history, admin]) {
    expect(modules).not.toContain('./security');
    expect(
      modules.some(
        (module) => module.startsWith('node:fs') || module === './documentPurger' || module === './adminAccess',
      ),
    ).toBe(false);
  }
  const historySource = parse(resolve(root, 'server/src/versionHistory.ts'));
  const storeImport = historySource.statements
    .filter(ts.isImportDeclaration)
    .find((node) => (node.moduleSpecifier as ts.StringLiteral).text === './history');
  expect(storeImport?.importClause?.isTypeOnly).toBe(true);
  const bindings = storeImport?.importClause?.namedBindings;
  const names = bindings && ts.isNamedImports(bindings) ? bindings.elements.map((element) => element.name.text) : [];
  expect(names).toContain('HistoryStore');
  expect(names).not.toContain('FileHistoryStore');
});
