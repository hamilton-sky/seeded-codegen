#!/usr/bin/env bash
# usage: run-plain.sh <task-file-stem> <model> <rep>
# Arm B: a plain AI coding agent gets the request and builds the API however it likes.
set -u
T=$(cd "$(dirname "$0")" && pwd)
task=$1; model=$2; rep=$3
out=${RUNS_DIR:-/home/claude/trial/runs}/plain/$task/$model/r$rep
rm -rf "$out"; mkdir -p "$out/app"
prompt="$(cat $T/tasks/COMMON.md)

$(cat $T/tasks/$task.md)

Build this in the current directory. Install any dependencies you need. When you are done, \`npm start\` must start the server. Do not ask questions; make reasonable choices and finish."
start=$(date +%s)
( cd "$out/app" && timeout 1500 claude -p "$prompt" --model "$model" --output-format json --max-turns 80 \
    --allowedTools "Read" "Write" "Edit" "Glob" "Grep" "Bash(npm *)" "Bash(npx *)" "Bash(node *)" "Bash(ls *)" "Bash(mkdir *)" "Bash(cat *)" "Bash(curl *)" \
    > "$out/agent.json" 2> "$out/agent.err" )
echo $(( $(date +%s) - start )) > "$out/seconds"
APP_DIR="$out/app" timeout 300 node --test --test-reporter=tap $T/acceptance/$task.test.mjs > "$out/acceptance.tap" 2>&1
grep -E '^# (pass|fail)' "$out/acceptance.tap" | tr '\n' ' ' > "$out/acceptance.summary"
echo "$task $model r$rep: $(cat $out/acceptance.summary) cost=$(node -e "try{console.log(require('$out/agent.json').total_cost_usd)}catch{console.log('?')}")"
