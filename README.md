# agent_review

Review staged, unstaged and untracked files across local repositories in a single Orca workspace. Open diffs side by side and send line notes to a chat in the same workspace.

[Русское руководство](README.ru.md) · [Changelog](CHANGELOG.md)

![Review a shipping change across local repositories](docs/images/review.png)

This guide covers the unreleased 0.8.0 candidate. The interface follows the browser language for Russian and defaults to English. The plugin keeps the original ID `git-review` for updates.

## Installation

Use Orca Desktop 1.4.314 or newer, Git and the Orca CLI. Install the extracted plugin folder from Settings → Plugins or run the following command in an Orca terminal on the desktop host.

```sh
"$ORCA_CLI_COMMAND" plugin install "$PWD"
```

Check the permissions and the source before approving the fingerprint Orca prints. This is a trusted Node.js worker. No npm dependencies or build step are needed. Linux is the primary target. Chat delivery requires the Orca CLI on the host. On Linux the worker looks for the Orca CLI shim or orca-ide if ORCA_CLI_COMMAND is unset.

## Review a change

1. Open a local repository or a folder containing several repositories. The panel checks the root and nested directories for a .git file or directory. It skips symlinks, common dependency directories and build caches. Refresh to discover new repositories immediately.
2. Open **agent_review** in the sidebar. Use **Refresh** to rescan. Switch between **Tree** and **List**. Hover a folder to reveal the double chevron for expanding or collapsing all its descendants.
   Hover a repository, folder or file and click the copy icon for its absolute path. Shift-click for a workspace-relative path.
   Drag a repository or folder above or below a sibling, or focus its heading and press Alt + ↑/↓. Repository order is shared by tree and list. Orca stores the names and order locally per workspace with storage:own. No files move on disk.
3. Pick **Changes** to compare the index with the working copy, or **Staged** to compare HEAD with the index. New files have an empty left column.
4. Click **+** by a line number on either side. Use **Save note** to keep a pending note or choose an open workspace chat and use **Send** to send it.
5. Click the speech bubble beside a file or repository to see pending notes. Select a note to open its line. Close the dialog with Escape. **Send all** sends all pending notes in this workspace to the selected chat.

## Data and limits

- Opening a diff creates a small tab marker named `git_review.orcareview` in the workspace root. In a Git root it can appear as an untracked file. You may add it to your local excludes or delete it after closing the tab. The plugin does not stage, commit or push changes.
- The worker reads local Git status and diffs and lists open chat agents. Orca grants workspace read/write access for discovering the current folder and opening a custom editor. Use only with trusted local repositories.
- Notes are held in memory per workspace. A plugin restart, update or app exit clears them. Sending includes the file path, line number, side, up to 400 characters of the code line and your comment. The message is passed as a CLI argument and may be visible to local process monitors. The selected agent may send it to its provider. Review sensitive content before sending.
- Remote workspaces, binary previews and conflict resolution are outside this release. Untracked files are limited to 750,000 bytes. Git command output is limited to 4 MB. Renames appear as removal and addition.
- If the chat cannot be confirmed, check the target chat before trying again.

## Troubleshooting

If a project is missing, verify that it is local and that Git can read it. Refresh after adding a repository. If no chat appears, start one in the same workspace and check the Orca CLI on the desktop host.

## Development

Run `node --test tests/*.mjs` with Node.js 20+ and Git. The tests use temporary repositories and a simulated Orca host. Run `"$ORCA_CLI_COMMAND" plugin validate .` before packaging.

See [contributing](CONTRIBUTING.md) and the [local packaging checklist](docs/RELEASE.md).
