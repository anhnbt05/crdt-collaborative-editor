import { execSync } from 'node:child_process';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';

// Corepack selects the packageManager version from the workspace manifest.
const licenses = JSON.parse(
  execSync('pnpm licenses list --prod --json', {
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
  }),
);
const sections = [
  '# Third-party notices',
  '',
  'Generated from the locked production dependency graph. Font licenses apply to the bundled font files. SyncWrite itself is MIT licensed.',
  '',
];
for (const [license, packages] of Object.entries(licenses).sort(([a], [b]) => a.localeCompare(b))) {
  for (const dependency of packages.sort((a, b) => a.name.localeCompare(b.name))) {
    const directory = dependency.paths[0];
    const files = (await readdir(directory))
      .filter((name) => /^(licen[cs]e|copying|notice)(\.|$)/i.test(name))
      .sort();
    sections.push(
      `## ${dependency.name} (${dependency.versions.join(', ')})`,
      '',
      `License: ${license}`,
      '',
    );
    if (files.length === 0) {
      const version = dependency.versions[0];
      const fallback = ['pg-types', 'pgpass', 'drizzle-orm'].includes(dependency.name)
        ? `${dependency.name}-${version}.txt`
        : dependency.name.startsWith('@hocuspocus/')
          ? `hocuspocus-${version}.txt`
          : dependency.name.startsWith('@tiptap/')
            ? `tiptap-${version}.txt`
            : dependency.name === 'punycode.js'
              ? `punycode-${version}.txt`
              : undefined;
      if (!fallback || dependency.versions.length !== 1)
        throw new Error(`Missing license text for ${dependency.name}; review before distribution.`);
      sections.push(await readFile(resolve('third-party/licenses', fallback), 'utf8'), '');
    }
    for (const file of files)
      sections.push(`### ${file}`, '', await readFile(join(directory, file), 'utf8'), '');
  }
}
await writeFile(
  resolve('client/public/third-party-notices.txt'),
  sections.join('\n').replace(/\r\n/g, '\n').trimEnd() + '\n',
);
console.log('Updated client/public/third-party-notices.txt');
