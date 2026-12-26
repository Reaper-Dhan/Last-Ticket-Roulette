#!/bin/sh
# Rebuilds public/models from the CC0 MakeHuman packs. A = folder with blender/, cfg/ (MPFB installed) and x/ (unpacked packs).
A=${A:-$HOME/.cache/hollow-six-assets}; H=$(cd "$(dirname "$0")" && pwd); export BLENDER_USER_RESOURCES=$A/cfg
[ "$1" = notex ] && shift || python3 -I "$H/textures.py" "$A/x" "$A/tex" || exit 1
for n in ${*:-anselm quill tamsin ode vesper rao ilse pell conductor}; do "$A/blender/blender" -b --python-exit-code 1 -P "$H/build.py" -- "$A/x" "$A/tex" "$H/../../public/models" $n $PREVIEW > "$A/build_$n.log" 2>&1 || echo "$n failed" & done; wait
node "$H/pack.mjs" "$H/../../public/models"
