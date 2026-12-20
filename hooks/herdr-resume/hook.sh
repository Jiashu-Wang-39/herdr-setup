#!/bin/sh
# Remembers which Claude Code session runs in which herdr terminal so the
# shell herdr recovers after a reboot/crash can resume it (see resume.zsh).
# usage: hook.sh start|end   (hook JSON on stdin)
[ -n "$HC_TERMINAL_ID" ] || exit 0
dir="$HOME/.claude/herdr-resume/sessions"
mkdir -p "$dir"
f="$dir/$HC_TERMINAL_ID"
input=$(cat)

case "$1" in
  start)
    sid=$(printf '%s' "$input" | /usr/bin/jq -r '.session_id // empty')
    cwd=$(printf '%s' "$input" | /usr/bin/jq -r '.cwd // empty')
    [ -n "$sid" ] || exit 0
    # find the claude process that ran this hook
    pid=$PPID
    for _ in 1 2 3 4 5; do
      case "$(ps -o comm= -p "$pid" 2>/dev/null)" in *claude*) break ;; esac
      pid=$(ps -o ppid= -p "$pid" 2>/dev/null | tr -d ' ')
      [ -n "$pid" ] || exit 0
    done
    printf '%s\n%s\n%s\n' "$sid" "$cwd" "$pid" > "$f"
    ;;
  end)
    # Forget only on a deliberate exit; a kill at shutdown keeps the record.
    reason=$(printf '%s' "$input" | /usr/bin/jq -r '.reason // empty')
    case "$reason" in prompt_input_exit|logout) rm -f "$f" ;; esac
    ;;
esac
exit 0
