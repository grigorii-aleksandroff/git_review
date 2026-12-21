# Changelog

## 0.11.1 (2026-12-21)

- Omit unset comparison values from Orca requests so initial and periodic scans pass input validation.

## 0.11.0 (2026-12-21)

- Switch all repositories between HEAD and master without checking out another branch.
- Show untracked files in red and label fallback references when local master is missing.
- Refresh the open diff on switch and include the comparison reference in new notes.

## 0.10.1 (2026-12-20)

- Expand a repository to see folders or changed files directly, without the extra All Changes row.

## 0.10.0 (2026-12-20)

- Show each path once under All Changes and compare HEAD with the working tree.
- Keep the same review open across staging and later edits. Refresh automatically while the sidebar is visible.
- Carry existing notes and review snapshots into the unified file view. If both comparisons had snapshots, the last stored entry wins.

## 0.9.0 (2026-12-19)

- Compare the current file with its last reviewed version using a compressed local snapshot.
- Jump between changes and collapse unchanged lines with three lines of context.
- Select code across multiple lines on either side to send one note with the range and quoted lines.
- Keep saved notes and quoted lines in local workspace storage until sent or deleted.
- Mark a comparison reviewed and flag subsequent changes separately for staged and working files.

## 0.8.2 (2026-12-19)

- Rename agent_review to Multi-Repo Git Review. The GitHub repository, plugin ID and review_page tab stay the same.
- Add a new cover and an English description showing how to send line comments from multiple repositories to one Orca chat.

## 0.8.1 (2026-12-19)

- Hide and restore whole repositories in the sidebar. Visibility is saved per workspace. Individual folders cannot be hidden.
- Pin hidden repositories to the bottom and place search above the toolbar.
- Align file status and change counts on the right. Switch between tree and list using the new icons.

## 0.8.0 (2026-12-19)

- Add a speech bubble icon and illustrated English and Russian guides.
- Reuse the visible `review_page` tab when changing files to keep split-pane chats in view.
- Reorder repositories and sibling folders by dragging or pressing Alt + ↑/↓. Remember the order per workspace using storage:own.
- Copy absolute or workspace-relative paths from a repository, folder or file on hover.
- Discover repositories under the active local workspace, including nested worktrees.
- Keep draft notes separate across workspaces and refresh the open comparison after a restore.
- Add English and Russian UI, a sample review and a local packaging check.
- Request workspace read and write permissions for project selection and opening the review tab. Review these permissions before updating.

## 0.7.0

- Multi-repository Git review with side-by-side comparisons and inline notes.
