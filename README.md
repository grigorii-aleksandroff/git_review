# git_review

Review staged, unstaged and untracked files across local repositories in a single Orca workspace. The current interface is in Russian.

## Installation

Use Orca Desktop 1.4.314 or newer, Git and the Orca CLI. Install the extracted plugin folder from Settings → Plugins or run the following command in an Orca terminal on the desktop host.

```sh
"$ORCA_CLI_COMMAND" plugin install "$PWD"
```

Check the permissions and the source before approving the fingerprint Orca prints. This is a trusted Node.js worker. No npm dependencies or build step are needed. Linux is the primary target. Chat delivery requires the Orca CLI on the host. On Linux the worker looks for the Orca CLI shim or orca-ide if ORCA_CLI_COMMAND is unset.

## Review a change

1. Open a local repository or a folder containing several repositories. The panel checks the root and direct child directories with a .git file or directory. It skips symbolic links to other repositories.
2. Open **git_review** in the sidebar. Use **Обновить** to rescan. Double chevrons expand or collapse a directory and all its descendants.
3. Pick **Changes** to compare the index with the working copy, or **Staged** to compare HEAD with the index. New files have an empty left column.
4. Click **+** by a line number on either side. Use **Сохранить** to keep a pending note or choose an open workspace chat and use **Отправить** to send it.
5. Click the speech bubble beside a file or repository to see pending notes. Select a note to open its line. Close the dialog with Escape. **Отправить все** sends all pending notes in this workspace to the selected chat.

## Data and limits

- Opening a diff creates a small tab marker named `git_review.orcareview` in the workspace root. In a Git root it can appear as an untracked file. You may add it to your local excludes or delete it after closing the tab. The plugin does not stage, commit or push changes.
- The worker reads local Git status and diffs and lists open chat agents. Orca grants workspace read/write access for discovering the current folder and opening a custom editor. Use only with trusted local repositories.
- Notes are held in memory per workspace. A plugin restart, update or app exit clears them. Sending includes the file path, line number, side, up to 400 characters of the code line and your comment. Review sensitive content before sending.
- Remote workspaces, binary previews and conflict resolution are outside this release. Untracked files are limited to 750,000 bytes. Git command output is limited to 4 MB. Renames appear as removal and addition.
- If the chat cannot be confirmed, check the target chat before trying again.

## Development

Run `node --test tests/*.mjs` with Node.js 20+ and Git. The tests use temporary repositories and a simulated Orca host. Run `"$ORCA_CLI_COMMAND" plugin validate .` before packaging.
