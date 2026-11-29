#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
FW_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
OUT_BIN="/tmp/lucekeys_core_tests"

gcc -std=c11 -Wall -Wextra -Werror -O2 \
  -I"${FW_DIR}/main/core" \
  "${FW_DIR}/tests/test_core.c" \
  "${FW_DIR}/main/core/gpio_safety.c" \
  "${FW_DIR}/main/core/led_power_limiter.c" \
  "${FW_DIR}/main/core/led_mapping.c" \
  "${FW_DIR}/main/core/ws_protocol.c" \
  -lm -o "${OUT_BIN}"

"${OUT_BIN}"
rm -f "${OUT_BIN}"
