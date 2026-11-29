#!/usr/bin/env bash
set -euo pipefail

provider_dir="$(cd "$(dirname "$0")" && pwd)"
output="$2"
cd "$1"
mkdir -p native/gen
flags=(-std=gnu11 -O2 -fwrapv -fno-strict-aliasing -Isrc -Iinclude -Ilang/eng/data -Inative/gen)
for fields in src/*.fields; do
  python3 tools/gen_struct.py "$fields" "native/gen/$(basename "$fields" .fields)_struct.h"
done
python3 tools/gen_struct.py lang/spa/engine/engine.fields native/gen/es_engine_struct.h
python3 tools/gen_rename.py lang/spa/engine,lang/spa/port es_ native/gen/es_rename.h

compile() {
  local source="$1"
  shift
  object="native/${source//\//_}.o"
  cc "${flags[@]}" "$@" -c "$source" -o "$object"
}

english=()
while IFS= read -r source; do
  compile "$source"
  english+=("$object")
done < <(find src -name '*.c' ! -path 'src/port/main.c' | sort)
python3 tools/gen_data.py lang/enu/data/engine.tvdata src native/en.s "${english[@]}"
compile native/en.s
english+=("$object")

british=()
while IFS= read -r source; do
  compile "$source"
  british+=("$object")
done < <(find lang/eng/port -name '*.c' | sort)

spanish=()
while IFS= read -r source; do
  compile "$source" -Ilang/spa/engine -include native/gen/es_rename.h
  spanish+=("$object")
done < <(find lang/spa/engine lang/spa/port -name '*.c' | sort)
python3 tools/gen_data.py --prefix es_ lang/spa/data/engine.tvdata lang/spa/engine,lang/spa/port native/es.s "${spanish[@]}"
compile native/es.s
spanish+=("$object")

cc "${flags[@]}" "$provider_dir/stream.c" "${english[@]}" "${british[@]}" "${spanish[@]}" -lm -o "$output"
