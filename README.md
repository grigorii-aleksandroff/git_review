<div align="center">
  <img src="assets/agent-review.png" alt="" width="76">
  <h1>Multi-Repo Git Review</h1>
  <p><strong>Review Git changes across repositories and send line comments to an Orca chat.</strong></p>
  <p><a href="README.ru.md">Русский</a> · <a href="#install">Install</a> · <a href="https://github.com/grigorii-aleksandroff/git_review/releases">Releases</a> · <a href="LICENSE">MIT</a> · <a href="CHANGELOG.md">Changelog</a></p>
</div>

Open a parent folder in Orca Desktop and keep your chat there. If a change spans a checkout service, a storefront and a documentation repository, you can review all three in one sidebar. Pick a file to compare it side by side, then leave a note on either version.

![A shipping rule changes from greater-than to greater-than-or-equal. An inline note asks for a boundary test. The sidebar shows three repositories.](docs/images/review.png)

## Install

You need Orca Desktop **1.4.314+**, Git and the Orca CLI on the desktop host. Tested on Linux. No npm install or build step is required.

Run this in an Orca terminal to install from GitHub.

```sh
"$ORCA_CLI_COMMAND" plugin install grigorii-aleksandroff/git_review@v0.11.0
```

Review the source and permissions below before running Orca’s approval command. Alternatively, download the [source ZIP](https://github.com/grigorii-aleksandroff/git_review/releases/download/v0.11.0/agent_review-0.11.0.zip), extract it and select the folder containing `orca-plugin.json` in **Settings → Plugins**. The plugin ID remains `git-review` for updates.

## From a diff to a chat

1. **Open the parent folder.** Select the speech bubble with − and + in the right sidebar. The plugin finds Git repositories in the root and nested folders. Use Refresh after adding a repository.
2. **Choose a comparison.** HEAD shows uncommitted changes. master compares the working tree directly to the local master tip, including your branch commits. If master is missing, the repository label shows the fallback, origin/master or HEAD. The plugin never fetches. Both views show untracked files in red with a ? until git add. Ignored files stay hidden. The visible sidebar checks every four seconds and prompts before refreshing an open note draft.
3. **Comment on code.** Select text across several lines in one column to open a comment box below the range. For one line, click **+** beside the line number on either side. Use **Save note** to keep reviewing, or choose a chat and click **Send** for that one comment.
4. **Review the batch.** The bubbles beside files and repositories show pending notes. Click one to jump to a line. Open **Notes** in the comparison header to check the whole workspace before clicking **Send all**.

![The flat file list and two pending notes about shipping and cart layout, ready to send to the Checkout review chat.](docs/images/notes.png)

The selected chat receives a single message with the context for each note. For example,

```text
Git review

checkout/src/shipping.js:5 (HEAD, after)
>   if (subtotal >= limit) return 0
Add a test for a subtotal exactly at the limit.

storefront/components/Cart.tsx:18 (HEAD, after)
> <Cart />
Check narrow screens.
```

## Arrange your workspace

| To do this | Use |
| --- | --- |
| Compare with the last review | Mark the file reviewed, then select **Since review** after more edits. The left column shows the previous review and the right column shows the current version. **Git diff** returns to the original comparison. |
| Jump between edits | Use **↑ / ↓** above the diff to move between changed blocks. |
| Reduce context | **Collapse unchanged** keeps three lines around edits and notes. Click a folded section to expand it or **Show all lines** to restore the full file. |
| Track review progress | Click **Mark reviewed** above the diff. A green check marks that comparison. An orange arrow indicates a subsequent change. Review again to update the check or click **Reviewed** to clear it. |
| Keep a chat visible below the diff | Focus the upper split before opening your first file. The plugin reuses the visible `review_page` tab. |
| Hide a repository | Hover over its heading and click the crossed-out eye. Restore it under **Hidden repositories → Show**. This only filters the sidebar. Pending notes still count toward **Send all**. |
| Find a file across repositories | Filter by name or path. Switch between **Tree** and **List**. |
| Move a repository or folder | Drag its heading above or below a sibling, or focus it and press **Alt + ↑/↓**. This only changes display order. |
| Open or close a whole branch | Hover over a folder and click its double chevron. The toolbar also expands or collapses everything. |
| Copy a path | Hover over a repository, folder or file. Click the copy icon for an absolute path or **Shift + click** for a workspace-relative path. |
| Save a note or cancel an edit | **Ctrl + Enter** saves the note. **Esc** cancels the edit. |

The interface uses Russian when Orca’s browser language is Russian and English otherwise.

## Permissions and privacy

This plugin runs a trusted Node.js worker with your user account’s access. Use it with trusted local projects.

- **Workspace read/write** lets the worker find the active folder and open the review editor. The first comparison creates a small `review_page` file in the workspace root. Git may list it as untracked. You can exclude it locally or delete it after closing the tab. The plugin does not stage, commit or push changes.
- **Plugin storage** remembers the folder names and display order separately for each workspace. Saved notes, including the quoted code lines, stay in local plugin storage until sent or deleted. Unsubmitted edits in an open form are temporary. Marking a file reviewed stores its identifier, a hash and a compressed copy of the right-hand text in Orca’s local plugin storage. Compression is not encryption. A new review replaces that snapshot. Removing the mark deletes it. Avoid saving sensitive content. Only files with current Git changes appear in the sidebar.
- **Chat delivery** uses the local Orca CLI to list open chats and send your selected comments. The message includes paths, line numbers, the side of each change and up to 400 characters of each quoted line. CLI arguments may be visible to local process monitors. The agent may forward content to its provider. Check sensitive snippets before sending.

## Troubleshooting

- **Missing repository?** Verify Git can read it locally. Discovery skips symlinks, common dependency directories and build caches.
- **No chat listed?** Open one in the same workspace and check the host CLI. If sending is unconfirmed, check the chat before retrying.
- **Missing preview?** This version reviews local text changes. Untracked files are limited to 750,000 bytes and Git output to 4 MB. Renames appear as deletion and addition. Remote workspaces, binary previews and conflict resolution are unsupported.

See [Contributing](CONTRIBUTING.md) for tests and the [release checklist](docs/RELEASE.md) for packaging.
