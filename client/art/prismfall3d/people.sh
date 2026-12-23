#!/usr/bin/env bash
# people.sh OUT.bin [name ...]: makes the figures (all of them, or the named ones) with one Blender
# for each processor core, and puts them together into the file that the game loads.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
out="$1"
shift
jobs="$(nproc)"
work="$(mktemp -d)"
trap 'rm -r "$work"' EXIT
names=("$@")
if [ ${#names[@]} -eq 0 ]; then
    mapfile -t names < <(cd "$here" && grep -hoP '^def \K(outfit|helmet|chest|backpack)\w+(?=\(\):)' people_outfits.py people_season.py people_gear.py)
fi
parts=()
for ((j = 0; j < jobs; j++)); do
    mine=()
    for ((i = j; i < ${#names[@]}; i += jobs)); do mine+=("${names[$i]}"); done
    [ ${#mine[@]} -gt 0 ] || continue
    parts+=("$work/$j.bin")
    blender -b --factory-startup -P "$here/people.py" -- export "$work/$j.bin" "${mine[@]}" > "$work/$j.log" 2>&1 &
done
wait
grep -hE "^FIGURE|Error|, line [0-9]+" "$work"/*.log || true
python3 "$here/people_merge.py" "$out" "${parts[@]}"
