#!/usr/bin/env bash
# Example PAPIRO_OCR_SCRIPT adapter using OCRmyPDF.
#
# Protocol:
#   ocr-ocrmypdf.sh <input_file> <output_prefix> [extra args...]
#
# The input can be an image or a PDF. The script creates:
#   <output_prefix>.txt   full extracted text (UTF-8)
#   <output_prefix>.pdf   final archive PDF
#
# Environment knobs used by this adapter:
#   PAPIRO_OCR_DPI=300        image DPI when the input is not a PDF
#   PAPIRO_OCR_THREADS=...    passed to ocrmypdf -j
#   PAPIRO_OCR_ROTATE=true    enable --rotate-pages
set -euo pipefail

if [ "$#" -lt 2 ]; then
  echo "usage: ocr-ocrmypdf.sh <input> <output_prefix> [extra args...]" >&2
  exit 2
fi

# OCR languages used by this adapter. Edit here, e.g. "chi_sim+eng" or "spa+eng".
LANGS="eng"

src="$1"
out_prefix="$2"
shift 2

out_pdf="${out_prefix}.pdf"
out_txt="${out_prefix}.txt"
mkdir -p "$(dirname "$out_prefix")"

args=(--skip-text -l "$LANGS")
case "${PAPIRO_OCR_ROTATE:-true}" in
  0|false|FALSE|no|NO|off|OFF) ;;
  *) args+=(--rotate-pages) ;;
esac
if [ -n "${PAPIRO_OCR_THREADS:-}" ]; then
  args+=(-j "$PAPIRO_OCR_THREADS")
fi
tmp=""
cleanup() { [ -n "$tmp" ] && rm -f "$tmp"; }
trap cleanup EXIT

if [ "$(head -c 5 "$src")" != "%PDF-" ]; then
  args+=(--image-dpi "${PAPIRO_OCR_DPI:-300}")
  # OCRmyPDF rejects images with an alpha channel: flatten transparency onto white first.
  if command -v magick >/dev/null 2>&1; then
    channels="$(magick identify -format '%[channels]' "$src" 2>/dev/null | head -1 || true)"
    case "$channels" in
      *a*)
        tmp="$(mktemp --suffix=.png)"
        magick "$src" -background white -alpha remove -alpha off "$tmp"
        src="$tmp"
        ;;
    esac
  fi
fi
args+=("$@")
args+=("$src" "$out_pdf")

ocrmypdf "${args[@]}"
pdftotext -layout -enc UTF-8 "$out_pdf" "$out_txt"
