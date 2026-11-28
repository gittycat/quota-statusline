# quota-statusline

A Claude Code status line showing your subscription quota.

![The status line in a Claude Code session, showing the path, git branch, model, 5-hour and 7-day quota, and output style](docs/screenshot.png)

With every segment showing:

```
…/dev/project main !? | Opus 5.5 high | 42K / 21% | 5h 40% 2:00h | 7d 20% 3:11d | default
```

From left to right:

- **Path**: the last two folders of the working directory.
- **Git**: the branch, then `!` if tracked files are modified and `?` if there are untracked files.
- **Model and effort level.**
- **Context**: tokens in the context window, and how full it is. Turns orange past 200K.
- **5h / 7d**: how much of the 5-hour and weekly subscription limits you have used, and the time
  until each resets. Green, then yellow from 70%, then orange from 90%.
- **Output style.**

## Install

Inside Claude Code:
```
/plugin install quota-statusline --marketplace gittycat/quota-statusline
```

Answer `y` to add the marketplace, then press Enter to install at the user scope.

From a shell:

```
claude plugin install quota-statusline --marketplace gittycat/quota-statusline
```

The plugin replaces whatever a `statusLine` command in your settings prints. If you have one,
you can remove it from `~/.claude/settings.json` once the plugin is installed, so it stops running
for nothing.

Requires a recent Claude Code with plugin hooks modules (built and tested on 2.1.332). Quota
figures appear only for claude.ai subscription logins (Pro, Max, Team), not API keys.

## Uninstall

```
/plugin uninstall quota-statusline
```

## Development

```
claude --plugin-dir ./quota-statusline   # run a session with the local copy
claude plugin validate .
claude plugin test .
```
