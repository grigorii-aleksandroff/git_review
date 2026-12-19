# Local release checklist

1. Run the [development checks](../CONTRIBUTING.md). Use `node scripts/preview.mjs --capture` and `node scripts/preview.mjs --ru --capture` to refresh both screenshot sets and inspect them for private information.
2. Check the version, repository URL, permissions and image metadata in orca-plugin.json. Review the changelog and update both guides for the final release.
3. Run `python3 scripts/package.py` for a local ZIP. Extract it into an empty directory and run `"$ORCA_CLI_COMMAND" plugin validate .` there.
4. In a disposable Orca workspace, test an empty folder, a single repository and nested repositories. Switch projects with a draft open. Check both diff sides, a restored file, note navigation and delivery to a designated test chat. Confirm a pre-existing marker remains intact.
5. Before redistribution obtain the owner's license choice, add the approved text in LICENSE and the matching SPDX identifier in the manifest. Run `python3 scripts/package.py --release` and repeat validation. The script checks presence only. Verify the terms manually.

No command here publishes anything. A public release can trigger [Orca discovery](https://orca.dev/plugins/add). Obtain explicit approval before pushing or tagging.
