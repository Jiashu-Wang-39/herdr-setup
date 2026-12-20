#!/bin/bash
# Installs this Herdr customization on a Mac: Herdr config + mods, the Claude Code /
# Codex hooks that feed Herdr, and the "Agent Status" floating window (+ widget).
# Safe to run again: everything it replaces is backed up first, and hooks are not duplicated.
set -e
cd "$(dirname "$0")"
SRC="$(pwd)"
TS="$(date +%Y%m%d-%H%M%S)"
say() { printf '\033[36m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[33m!!\033[0m  %s\n' "$*"; }

# 0. Preconditions -------------------------------------------------------------
if [ ! -e "$HOME/.local/bin/herdr-app" ]; then
  warn "Herdr isn't installed yet (no ~/.local/bin/herdr-app). Install Herdr first, open it once, quit it, then re-run."
  exit 1
fi
if pgrep -x Herdr >/dev/null 2>&1; then
  warn "Herdr is running. Quit it (Cmd-Q) so it doesn't overwrite the new config, then re-run."
  exit 1
fi
command -v python3 >/dev/null || { warn "python3 is missing: run 'xcode-select --install' first."; exit 1; }

# 1. Herdr config ---------------------------------------------------------------
CFG="$HOME/.config/herdr-app"
if [ -d "$CFG" ]; then
  say "Backing up $CFG -> $CFG-backup-$TS"
  cp -R "$CFG" "$CFG-backup-$TS"
fi
mkdir -p "$CFG"
say "Copying Herdr settings, keybindings, themes, layouts and mods"
cp -R herdr-app-config/. "$CFG/"

# 2. Hooks ----------------------------------------------------------------------
install_hooks() {  # $1 = ~/.claude or ~/.codex
  local dest="$1/hooks"
  mkdir -p "$dest"
  for h in herdr-resume herdr-subagent-tabs herdr-turn-state; do
    mkdir -p "$dest/$h"
    cp -R "hooks/$h/." "$dest/$h/"
  done
  chmod +x "$dest/herdr-subagent-tabs/claude-subagent" "$dest/herdr-turn-state/hook.sh"
  mkdir -p "$dest/herdr-subagent-tabs/state" "$dest/herdr-turn-state/over"
}
say "Installing Claude Code hooks into ~/.claude/hooks"
install_hooks "$HOME/.claude"
mkdir -p "$HOME/.claude/herdr-resume/sessions"
# The Agent Status panel and Herdr mods read state from ~/.claude/hooks/..., so the
# hook scripts always write there, even when Codex runs them.

# Merge hook entries into a settings JSON, skipping commands already present.
merge_hooks() {  # $1 = target json, $2 = fragment json
  python3 - "$1" "$2" <<'PY'
import json, os, sys
target, frag = sys.argv[1], sys.argv[2]
cur = json.load(open(target)) if os.path.exists(target) and os.path.getsize(target) else {}
add = json.load(open(frag))["hooks"]
hooks = cur.setdefault("hooks", {})
cmds = lambda groups: {h.get("command") for g in groups for h in g.get("hooks", [])}
for event, groups in add.items():
    have = hooks.setdefault(event, [])
    for g in groups:
        if not ({h["command"] for h in g["hooks"]} & cmds(have)):
            have.append(g)
json.dump(cur, open(target, "w"), indent=2)
open(target, "a").write("\n")
PY
}
S="$HOME/.claude/settings.json"
[ -f "$S" ] && cp "$S" "$S.bak-herdr-$TS"
say "Adding herdr hooks to ~/.claude/settings.json"
merge_hooks "$S" hooks/claude-settings-hooks.json

if [ -d "$HOME/.codex" ]; then
  say "Installing Codex hooks into ~/.codex/hooks"
  install_hooks "$HOME/.codex"
  sed "s#__HOME__#$HOME#g" hooks/codex-hooks.template.json > "/tmp/codex-hooks-$TS.json"
  [ -f "$HOME/.codex/hooks.json" ] && cp "$HOME/.codex/hooks.json" "$HOME/.codex/hooks.json.bak-herdr-$TS"
  merge_hooks "$HOME/.codex/hooks.json" "/tmp/codex-hooks-$TS.json"
  rm -f "/tmp/codex-hooks-$TS.json"
else
  warn "No ~/.codex folder: skipped Codex hooks (re-run after installing Codex if you want them)."
fi

# 3. Auto-resume Claude sessions after reboot (zshrc) ----------------------------
Z="$HOME/.zshrc"
if ! grep -q 'herdr-resume/resume.zsh' "$Z" 2>/dev/null; then
  say "Adding herdr auto-resume line to ~/.zshrc"
  [ -f "$Z" ] && cp "$Z" "$Z.bak-herdr-$TS"
  printf '\n# herdr: auto-resume Claude Code sessions after reboot\n[[ -r ~/.claude/hooks/herdr-resume/resume.zsh ]] && source ~/.claude/hooks/herdr-resume/resume.zsh\n' >> "$Z"
fi

# 4. Agent Status floating window ------------------------------------------------
APP="/Applications/Agent Status.app"
osascript -e 'quit app "Agent Status"' >/dev/null 2>&1 || true
mkdir -p "$HOME/.local/share/agent-status"
cp -R agent-status/. "$HOME/.local/share/agent-status/"
rm -f "$HOME/.local/share/agent-status/prebuilt-Agent-Status.app.zip" "$HOME/.local/share/agent-status/local.herdr.agent-status.plist"
built=0
if command -v swiftc >/dev/null 2>&1; then
  say "Building Agent Status.app from source (swiftc)"
  if sh "$HOME/.local/share/agent-status/build.sh"; then built=1; else warn "Build failed, using the prebuilt app instead."; fi
fi
if [ "$built" = 0 ]; then
  say "Installing prebuilt Agent Status.app"
  rm -rf "$APP"
  ditto -x -k agent-status/prebuilt-Agent-Status.app.zip /Applications/
  xattr -dr com.apple.quarantine "$APP" 2>/dev/null || true
  /System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$APP" || true
  pluginkit -a "$APP/Contents/PlugIns/AgentStatusWidget.appex" 2>/dev/null || true
fi

say "Starting Agent Status at every login (LaunchAgent)"
LA="$HOME/Library/LaunchAgents/local.herdr.agent-status.plist"
mkdir -p "$HOME/Library/LaunchAgents"
cp agent-status/local.herdr.agent-status.plist "$LA"
launchctl bootout "gui/$(id -u)" "$LA" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$LA" 2>/dev/null || open -a "$APP"

say "Done. Open Herdr; the Agent Status panel should be floating in a screen corner."
