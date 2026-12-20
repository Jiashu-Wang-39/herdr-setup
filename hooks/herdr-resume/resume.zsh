# Sourced from ~/.zshrc. When herdr recovers a terminal whose Claude Code
# session died (reboot, crash), resume that conversation automatically.
# Skip once with: HERDR_NO_RESUME=1, or forget it: rm the file it names.
() {
  [[ -o interactive && -n "$HC_TERMINAL_ID" && -z "$HERDR_NO_RESUME" ]] || return
  local f="$HOME/.claude/herdr-resume/sessions/$HC_TERMINAL_ID"
  [[ -r "$f" ]] || return
  local lines=("${(@f)$(<"$f")}")
  local sid=$lines[1] dir=$lines[2] pid=$lines[3]
  [[ -n "$sid" ]] || return
  # still running? then this isn't a recovered terminal
  if [[ -n "$pid" ]] && ps -o comm= -p "$pid" 2>/dev/null | grep -q claude; then
    return
  fi
  rm -f "$f"   # the resumed session writes it again; avoids loops if resume fails
  [[ -n "$dir" && -d "$dir" ]] && cd "$dir"
  print -P "%F{cyan}↻ Resuming Claude session $sid%f  (Ctrl+C now to skip)"
  sleep 1 || return
  claude --resume "$sid"
}
