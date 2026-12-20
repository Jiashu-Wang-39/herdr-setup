#!/bin/sh
# Claude Code tells Herdr "working" for as long as a background shell runs, even
# after its turn is over. This keeps a marker per Herdr terminal meaning "the turn
# is over"; Herdr mods and the Agent Status panel treat working + marker as done.
#   hook.sh end    (Stop)              -> write the marker (epoch ms)
#   hook.sh start  (UserPromptSubmit, SessionStart, PreToolUse) -> remove it
[ -n "$HC_TERMINAL_ID" ] || exit 0
f="$HOME/.claude/hooks/herdr-turn-state/over/$HC_TERMINAL_ID"
input=$(cat)
case "$1" in
  end) python3 -c 'import time;print(int(time.time()*1000))' > "$f.tmp" && mv "$f.tmp" "$f" ;;
  start)
    # A subagent's tool calls don't mean the main conversation started a new turn.
    case "$input" in *'"agent_id"'*) exit 0 ;; esac
    rm -f "$f" ;;
esac
exit 0
