import { readdirSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../', import.meta.url));
const client = resolve(root, 'client/src');
const server = resolve(root, 'server/src');
const ui = resolve(client, 'shared/ui');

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
  const result: string[] = [];
  const visit = (node: ts.Node) => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    )
      result.push(node.moduleSpecifier.text);
    if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        node.expression.getText() === 'require')
    ) {
      const argument = node.arguments[0];
      if (argument && ts.isStringLiteral(argument)) result.push(argument.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(parse(path));
  return result;
}
function inside(directory: string, path: string): boolean {
  const name = relative(directory, path);
  return name === '' || (!name.startsWith('..') && !name.includes(':'));
}

it('views compose shared buttons and dialogs and delegate HTTP work', () => {
  const failures: string[] = [];
  for (const path of sourceFiles(client).filter((path) => path.endsWith('.tsx'))) {
    const source = parse(path);
    const visit = (node: ts.Node) => {
      const location = relative(root, path);
      if (
        (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
        node.tagName.getText(source) === 'button' &&
        path !== resolve(ui, 'Button.tsx')
      )
        failures.push(`${location}: native button outside Button`);
      if (ts.isCallExpression(node)) {
        const name = node.expression.getText(source);
        if (['fetch', 'window.fetch', 'globalThis.fetch', 'accessRequest', 'httpClient'].includes(name))
          failures.push(`${location}: HTTP request in a view`);
        if (name === 'createPortal' && !['Dialog.tsx', 'MovablePortal.tsx'].some(file => path === resolve(ui, file)))
          failures.push(`${location}: portal outside shared UI primitives`);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  expect(failures).toEqual([]);
});

it('shared code stays independent and client controllers do not import views', () => {
  const failures: string[] = [];
  const shared = resolve(client, 'shared');
  for (const path of sourceFiles(client)) {
    for (const module of imports(path).filter((name) => name.startsWith('.'))) {
      const target = resolve(dirname(path), module);
      const controller = /[/\\](hooks|api|queries|model|infrastructure)[/\\]/.test(
        relative(client, path),
      );
      if (inside(shared, path) && inside(client, target) && !inside(shared, target))
        failures.push(`${relative(root, path)}: shared imports ${module}`);
      if (inside(ui, path) && !inside(ui, target))
        failures.push(`${relative(root, path)}: primitive imports ${module}`);
      if (controller && /[/\\](components|ui)[/\\]/.test(target))
        failures.push(`${relative(root, path)}: controller imports ${module}`);
      if (inside(resolve(client, 'features'), path) && inside(resolve(client, 'app'), target))
        failures.push(`${relative(root, path)}: feature imports app`);
    }
  }
  expect(failures).toEqual([]);
});

it('server dependencies point inward and keep framework and file adapters outside application and domain', () => {
  const failures: string[] = [];
  const shared = resolve(root, 'shared');
  const domain = resolve(server, 'domain');
  const application = resolve(server, 'application');
  const infrastructure = resolve(server, 'infrastructure');
  const presentation = resolve(server, 'presentation');
  const bootstrap = resolve(server, 'bootstrap');
  for (const path of sourceFiles(server)) {
    for (const module of imports(path)) {
      const target = module.startsWith('.') ? resolve(dirname(path), module) : null;
      const allowed = inside(domain, path)
        ? target && (inside(domain, target) || inside(shared, target))
        : inside(application, path)
          ? target &&
            (inside(application, target) || inside(domain, target) || inside(shared, target))
          : inside(infrastructure, path)
            ? !target || (!inside(presentation, target) && !inside(bootstrap, target))
            : inside(presentation, path)
              ? !target || (!inside(infrastructure, target) && !inside(bootstrap, target))
              : true;
      if (!allowed) failures.push(`${relative(root, path)} imports ${module}`);
      if (
        target &&
        inside(resolve(infrastructure, 'persistence'), path) &&
        inside(resolve(infrastructure, 'security'), target)
      )
        failures.push(`${relative(root, path)} depends on a concrete security adapter: ${module}`);
    }
  }
  expect(failures).toEqual([]);
});

it('the React collaboration hook delegates protocol, transport and draft ownership to one session adapter', () => {
  const modules = imports(resolve(client, 'features/editor/hooks/useCollaboration.ts'));
  expect(modules).toContain('../infrastructure/collaborationSession');
  expect(modules).not.toContain('yjs');
  expect(modules).not.toContain('@hocuspocus/provider');
  expect(modules.some((module) => /localDraft|persistBeforeReload/.test(module))).toBe(false);
});

it('browser HTTP requests go through the shared client', () => {
  const failures: string[] = [];
  const adapter = resolve(client, 'shared/http/httpClient.ts');
  for (const path of sourceFiles(client)) {
    if (path === adapter) continue;
    const source = parse(path);
    const visit = (node: ts.Node) => {
      if (
        ts.isCallExpression(node) &&
        ['fetch', 'window.fetch', 'globalThis.fetch'].includes(node.expression.getText(source))
      ) {
        failures.push(relative(root, path));
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  expect(failures).toEqual([]);
});
