# R-ID: Indonesian terminology and default language

## What changed

- `packages/i18n/src/locales/id/*.json`: values only. Glossary from `SPEC.md` section 6, "kamu" register.
- `apps/web/lantabura/language.ts` (`toDisplayLanguage`): a profile language of `en` is displayed as `id`.
  Used by `apps/web/store/user/profile.store.ts` and by the language dropdown in
  `apps/web/components/settings/profile/content/pages/preferences/language-and-timezone-list.tsx`.
- `packages/i18n/src/core/instance.ts`: with no stored language (first visit, signed-out pages), start in `id`.
  `FALLBACK_LANGUAGE` (fallback for missing keys) stays `en`.
- `lantabura/sql/set-language-id.sql`: one-off update of existing `en` profiles to `id`.

## Accepted trade-off

`en` is the backend default, so the web app cannot tell "never chose" apart from "chose English".
A user who explicitly picks English is shown Indonesian, and the dropdown also reads "Indonesian".

## Not covered

- `apps/space` and `apps/admin` are unchanged.
- Hardcoded strings in upstream components (not passed through `t()`) stay in English.

## Deploying the SQL (exact revert)

On the server, save the affected profile ids first, then update. The saved list allows an exact revert:

```bash
P=rq9vi9ymq7vqo6yl7iq2qv2g; B=/mnt/data/plane/backups; ST=$(date +%Y%m%d-%H%M%S)
docker exec plane-db-$P sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" psql -U "$POSTGRES_USER" -d plane -At -c "SELECT id FROM profiles WHERE language = '"'"'en'"'"'"' > $B/profiles-language-en-$ST.txt
wc -l $B/profiles-language-en-$ST.txt
docker exec -i plane-db-$P sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d plane' < lantabura/sql/set-language-id.sql
```

Revert only those profiles:

```bash
ids=$(paste -sd, $B/profiles-language-en-$ST.txt | sed "s/[^,]*/'&'/g")
docker exec plane-db-$P sh -c "PGPASSWORD=\"\$POSTGRES_PASSWORD\" psql -U \"\$POSTGRES_USER\" -d plane -c \"UPDATE profiles SET language='en' WHERE id IN ($ids)\""
```

## Writing new Indonesian strings

This fork overrides the upstream `translate` skill for `id`: use "kamu" (not "Anda"), and keep these
in English: work item, sub-work item, cycle, module, backlog, intake, epic, estimate, label, wiki,
page(s), view(s), workspace, project, sticky. Merging upstream may reintroduce the old terms in
new keys.
