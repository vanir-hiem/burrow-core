# burrow-core

Shared library for the Burrow apps (burrow-buddy, burrow-hub, burrow-server). Plain JS, Node 20+, no dependencies.

- Check a change with `npm test` (node:test). Add a test for every behaviour change.
- Keep it small: only code used by at least two apps. No app-specific or personal defaults here.
- Follow docs/design-rules.md. Changing a rule needs a decision record in docs/decisions/.
- Releases: bump `version` in package.json, add a CHANGELOG.md entry, tag `vX.Y.Z`. Apps pin by tag.
