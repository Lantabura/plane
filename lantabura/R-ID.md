# R-ID: Indonesian terminology and default language

## What changed

- `packages/i18n/src/locales/id/*.json`: values only. Glossary from `SPEC.md` section 6, "kamu" register.
- `apps/web/store/user/profile.store.ts`: a profile language of `en` is displayed as `id`.
- `lantabura/sql/set-language-id.sql`: one-off update of existing `en` profiles to `id`.

## Accepted trade-off

`en` is the backend default, so the web app cannot tell "never chose" apart from "chose English".
A user who explicitly picks English is shown Indonesian. The language dropdown still reads
"English" for a profile stored as `en`. After the SQL has run, existing users read "Indonesian";
new users read "English" until they pick Indonesian.

## Not covered

- Signed-out pages use the browser's stored language, or English on a first visit and after sign-out.
- `apps/space` and `apps/admin` are unchanged.
- Hardcoded strings in upstream components (not passed through `t()`) stay in English.

## Writing new Indonesian strings

This fork overrides the upstream `translate` skill for `id`: use "kamu" (not "Anda"), and keep these
in English: work item, sub-work item, cycle, module, backlog, intake, epic, estimate, label, wiki,
page(s), view(s), workspace, project, sticky. Merging upstream may reintroduce the old terms in
new keys.
