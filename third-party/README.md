# Upstream license copies

Some locked npm packages omit a license file. The notice generator uses these reviewed, version-specific copies instead of guessing from an SPDX identifier:

- Hocuspocus 2.15.3: [upstream LICENSE.md](https://github.com/ueberdosis/hocuspocus/blob/v2.15.3/LICENSE.md).
- Tiptap 2.27.3: [LICENSE.md at the npm package gitHead](https://github.com/ueberdosis/tiptap/blob/0ed4a30a6cda23799a01881f67d01ad218a2ac6d/LICENSE.md).
- Tiptap collaboration cursor 2.26.2: [upstream LICENSE.md](https://github.com/ueberdosis/tiptap/blob/v2.26.2/LICENSE.md).
- Punycode.js 2.3.1: [upstream LICENSE-MIT.txt](https://github.com/mathiasbynens/punycode.js/blob/v2.3.1/LICENSE-MIT.txt).
- Drizzle ORM 0.45.4: [upstream Apache-2.0 LICENSE](https://github.com/drizzle-team/drizzle-orm/blob/main/LICENSE), matching the published package metadata.
- pg-types 2.2.0 and pgpass 1.0.5: complete MIT notices in the respective published package README files.

The Better Auth optional peers for its migration CLI and test helpers are excluded from the server runtime graph. Schema generation uses a pinned Drizzle Kit command; schema migrations execute through the locked Drizzle ORM migrator.

`pnpm notices` reads the locked production dependency graph and copies copyright and license texts into `client/public/third-party-notices.txt`. It fails if a dependency is missing a license text or a reviewed fallback. Vite regenerates this ignored artifact before serving or building. Run `pnpm notices` to inspect it after dependency updates. Review missing license text and add a version-specific fallback when needed. Fontsource's installed SIL OFL texts are included without changing the fonts or their reserved names. Development tools remain governed by their own licenses; inspect all of them with `pnpm licenses list`.
