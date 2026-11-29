#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
FW_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
IDF_IMAGE="${IDF_IMAGE:-espressif/idf:v5.4.1}"

echo ">>> Compilation firmware ESP32-S3 via Docker (${IDF_IMAGE})..."
docker run --rm \
  -u "$(id -u):$(id -g)" \
  -e HOME=/tmp \
  -v "${FW_DIR}:/project" \
  -w /project \
  "${IDF_IMAGE}" \
  bash -c "if [ ! -f sdkconfig ]; then idf.py set-target esp32s3; fi && idf.py build && (cd build && esptool.py --chip esp32s3 merge_bin -o lucekeys_merged.bin @flash_args)"

echo ">>> Build termine :"
echo "  - OTA Wi-Fi (.bin)       : ${FW_DIR}/build/lucekeys.bin"
echo "  - Flash complet / Web    : ${FW_DIR}/build/lucekeys_merged.bin"
