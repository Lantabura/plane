# UI/UX feedback, round 2 (release `lb.7`)

Scoped with the owner on 2026-12-23. Work branch `lantabura/ui-ux-feedback`. Round 1: `FEEDBACK-1.md`.
`lb.7` holds only this; later feedback goes to `lb.8`.

## Request and scope

Bring the drag and drop UI/UX of round 1 to the comment box: the new comment and the edit form, on the full work
item page, in the peek view and in Intake. In Intake the description and the attachments get the round 1 behaviour
too. No backend change: the API takes only JPEG, PNG, WebP and GIF as comment assets, so every other file becomes an
attachment of the work item, linked from the comment.

## A. Overlay

- Dragging a file shows the overlays of the description, the attachments and the comment box together. The whole
  comment box is the target, toolbar and button included. No substitute when the box is not on screen.
- It accepts every file, so it has no warning tone. Caption: images show in the comment, other files go to
  Attachments, max X MB per file, up to 10 files.

## B. Files dropped on or pasted into a comment

| File                                                          | Result                                                               |
| ------------------------------------------------------------- | -------------------------------------------------------------------- |
| JPG, PNG, WebP, GIF                                           | Image in the comment, not in Attachments                             |
| Any other type                                                | Uploaded to Attachments; the comment gets a link "📎 name" to it     |
| Over the size limit, or past 10 per drop (all types together) | Skipped, with the round 1 toasts                                     |
| Upload failed or refused by the API                           | Taken out of the comment, one toast with the count; the rest is kept |

- Drop: each on its own line under the top-level block under the pointer, or at the end. In an empty comment the first
  one comes first, without a blank line above. Paste: at the cursor.
- While a file uploads, the comment box shows "Uploading name…"; the link appears when the upload is done.
- Comment, Save and Enter stay blocked until every upload of that comment has ended. (Upstream clears its one
  `uploadInProgress` flag when the first of several images ends, so a comment could be sent with broken images.)
  Holds for images from the toolbar button too.
- Everybody who can comment can attach this way, also where the attachments section is read-only for them (the API
  allows it).

## C. The link

- A plain click opens the lightbox of round 1; a click with a modifier key downloads, as does the link in an e-mail.
- Removing the link or the comment, or never sending it, does not delete the attachment (undo would bring back a dead
  link, other comments may link it, and only an admin or the uploader may delete).
- When the attachment was deleted the link stays; a click shows a toast that says so.

## D. Description and Intake

- Description: at most 10 images per drop or paste, too large ones skipped with a toast instead of the editor's
  `alert()`. Other files still get the toast that points to Attachments, now on paste too.
- Intake: the description and the attachments work as in round 1 (overlay, several files, also from the picker).
  The Intake attachments section has hard-coded English text; it becomes translated.

## Technical contract

New code in `apps/web/lantabura/`. Upstream edits are marked `lantabura:` and listed in `upstream-touchpoints.yml`.

- **Wrappers** `lantabura/comment-drop/comment-create.tsx` and `comment-edit-form.tsx`, imported instead of the
  upstream ones in `issue-activity/root.tsx` and `comments/card/display.tsx`.
- **Submit gate:** a new optional prop on both upstream components,
  `submitGate?: { blocked: boolean; isBlocked: () => boolean }`. `blocked` goes into `canSubmit`; the submit function
  returns first thing when `isBlocked()`. It is a function on a ref because the editor's Enter extension may hold an
  old closure.
- **What blocks:** file uploads of this comment in flight, and image nodes _present in the document_ whose upload is
  in flight (`uploadCommentAsset` running for that node id) or about to start (status `pending` with a `drop` entry in
  the editor's `imageComponent` file map). Never the status alone: an old comment may hold a broken image, and it
  must stay editable.
- **Link:** a line `📎 name`; the name is the link, with an absolute `href` (attachment `asset_url` on this origin).
  The icon stands outside, because the editor's link popup acts on the first node of a link only. The insert position follows
  edits made during the upload.
- **Clicks:** one listener on the window (capture) mounted with the lightbox host, for anchors inside `.ProseMirror`
  whose path is a work item attachment URL. ProseMirror opens links on mouseup, so mousedown must not reach it.
- **DOM attributes:** container `data-lantabura-comment-box="create" | "edit"`; upload row
  `data-lantabura-comment-uploading`; overlay `data-lantabura-drop-target="comment"`; Intake attachments container
  `data-lantabura-intake-attachments`.
- **Strings** in `lantabura.drop_zone`: `comment_caption` (`size`, `max`), `comment_uploading` (`name`),
  `comment_upload_failed` (`count`), `attachment_deleted_title`, `attachment_deleted`, `intake_pick`,
  `intake_uploading`.

## Tests

- Unit: limits across types, insert position in an empty document, position mapping, gate, link URL parsing.
- `lantabura/acceptance/r7-comment.mjs`, in `run.sh`; real drags through CDP on Chromium as in `r6-drop.mjs`.
- The full acceptance on both browsers, with `r6-*` still passing.
