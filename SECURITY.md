# Security

`fix-your-prompt-files` reads the prompt files Claude Code loads and the list of installed plugins, keeps a list of quoted sentences on your machine, and writes to a prompt file only when you press a button, saving a backup of its bytes beside the list entry first. It makes no network call; besides the list, the backups and the file you pressed to change, it writes only its log.

If you find a way for it to write a file without your press, to write other words or another file than it showed, or to lose a file's content, report it privately through [GitHub's private vulnerability reporting](https://github.com/rezzminator/fix-your-prompt-files/security/advisories/new) instead of a public issue. Include Claude Code's version, the terminal and the steps.
