#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
FW_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
IDF_IMAGE="${IDF_IMAGE:-espressif/idf:v5.4.1}"
PORT="${1:-/dev/ttyUSB0}"

if [[ ! -e "${PORT}" ]]; then
  echo "Port serie introuvable : ${PORT}"
  echo "Branchez le cable USB sur le port UART (gauche vue composants, puce CP2102) de l'ESP32-S3 et verifiez ls /dev/ttyUSB* /dev/ttyACM*"
  exit 1
fi

echo ">>> Flashage initial ESP32-S3 sur ${PORT} via Docker (${IDF_IMAGE})..."
docker run --rm -it \
  --device="${PORT}:${PORT}" \
  -e HOME=/tmp \
  -v "${FW_DIR}:/project" \
  -w /project \
  "${IDF_IMAGE}" \
  bash -c "idf.py -p ${PORT} flash monitor"
