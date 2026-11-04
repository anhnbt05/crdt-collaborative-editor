# Domain Docs

How engineering skills should read this repository's domain documentation.

## Before exploring

- Read GLOSSARY.md at the repository root when it exists.
- Read relevant decisions in docs/adr/ when that directory exists.
- If either is absent, proceed silently. Do not suggest creating them upfront; create them lazily when domain terms or decisions are resolved.

## File structure

This is a single-context repository. Keep one GLOSSARY.md at the root and architecture decision records in docs/adr/.

## Use the glossary's vocabulary

When output names a domain concept, use the term defined in GLOSSARY.md. If a needed concept is missing, reconsider the wording or note the gap for domain modeling.

## Flag ADR conflicts

If output contradicts an existing ADR, surface the conflict explicitly instead of silently overriding the decision.
