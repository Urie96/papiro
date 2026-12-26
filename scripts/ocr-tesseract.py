#!/usr/bin/env python3
"""Example PAPIRO_OCR_SCRIPT adapter for Tesseract.

Protocol:
  ocr-tesseract.py <input_file> <output_prefix> [extra args...]

The input can be an image or a PDF. The script must create:
  <output_prefix>.txt   full extracted text (UTF-8)
  <output_prefix>.pdf   final archive PDF

Everything else (OCR, orientation correction, preserving original PDF pages, overlaying an
invisible text layer) happens here, so Papiro does not need to know about rotation or PDF
internals. Environment knobs used by this example:
  LANGS (edit the constant below; e.g. "chi_sim+eng")
  PAPIRO_OCR_DPI=300
  PAPIRO_OCR_THREADS=min(cpus, 2)
  PAPIRO_OCR_ROTATE=true
  PAPIRO_OCR_ROTATE_BELOW=75
  PAPIRO_OCR_ROTATE_CONFIDENCE=10
"""

import concurrent.futures
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

# OCR languages used by this adapter. Edit here, e.g. "chi_sim+eng" or "spa+eng".
LANGS = "chi_sim+eng"


def env_bool(name, default):
    v = os.environ.get(name)
    if v is None or not v.strip():
        return default
    return v.strip().lower() not in ("0", "false", "no", "off")


def env_int(name, default):
    try:
        return int(os.environ.get(name, "").strip())
    except ValueError:
        return default


def env_float(name, default):
    try:
        return float(os.environ.get(name, "").strip())
    except ValueError:
        return default


def run(cmd, capture=False):
    return subprocess.run(
        [str(x) for x in cmd],
        check=True,
        stdout=subprocess.PIPE if capture else subprocess.DEVNULL,
        stderr=subprocess.PIPE,
        text=capture,
    )


def has_osd():
    try:
        out = subprocess.run(
            ["tesseract", "--list-langs"],
            check=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            text=True,
        ).stdout
    except Exception:
        return False
    return any(line.strip() == "osd" for line in out.splitlines())


def confidence(tsv: Path):
    try:
        lines = tsv.read_text(errors="replace").splitlines()[1:]
    except OSError:
        return None
    confs = []
    for line in lines:
        c = line.split("\t")
        if len(c) > 11 and c[0] == "5" and len(c[11].strip()) > 1:
            try:
                confs.append(float(c[10]))
            except ValueError:
                pass
    return len(confs), (sum(confs) / len(confs) if confs else 0.0)


def detect_rotation(img: Path, dpi):
    try:
        cmd = ["tesseract", img, "stdout", "--psm", "0"]
        if dpi:
            cmd += ["--dpi", dpi]
        out = subprocess.run(
            [str(x) for x in cmd],
            check=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            text=True,
        ).stdout
    except Exception:
        return 0
    fields = {}
    for line in out.splitlines():
        for key in ("Rotate:", "Orientation confidence:"):
            if line.startswith(key):
                try:
                    fields[key] = float(line[len(key) :].strip())
                except ValueError:
                    pass
    r = fields.get("Rotate:")
    c = fields.get("Orientation confidence:")
    threshold = env_float("PAPIRO_OCR_ROTATE_CONFIDENCE", 10.0)
    if r is not None and c is not None and c >= threshold and r in (90.0, 180.0, 270.0):
        return int(r)
    return 0


def ocr_image(img: Path, base: Path, langs, extra, dpi, pdf_page, rotate_ok):
    def tesseract_pass(flags):
        cmd = ["tesseract", img, base, "-l", langs]
        if dpi:
            cmd += ["--dpi", dpi]
        if pdf_page:
            cmd += ["-c", "textonly_pdf=1"]
        cmd += flags
        cmd += list(extra)
        cmd += ["txt", "pdf", "tsv"]
        run(cmd)

    tesseract_pass([])
    conf = confidence(base.with_suffix(".tsv"))
    if conf is not None and rotate_ok:
        words, mean = conf
        below = env_float("PAPIRO_OCR_ROTATE_BELOW", 75.0)
        if words < 8 or mean < below:
            rot = detect_rotation(img, dpi)
            if rot:
                tesseract_pass(["--psm", "1"])
                return rot
    return 0


def pdf_pages(pdf: Path):
    out = run(["pdfinfo", pdf], capture=True).stdout
    for line in out.splitlines():
        if line.startswith("Pages:"):
            try:
                return int(line.split(":", 1)[1].strip())
            except ValueError:
                pass
    return 0


def native_dpis(pdf: Path):
    out = run(["pdfimages", "-list", pdf], capture=True).stdout
    result = {}
    for line in out.splitlines()[2:]:
        c = line.split()
        if len(c) > 12:
            try:
                page, ppi = int(c[0]), int(c[12])
                result[page] = max(result.get(page, 0), ppi)
            except ValueError:
                pass
    return result


def alnum_count(text):
    return sum(1 for ch in text if ch.isalnum())


def process_pdf(src: Path, out_prefix: Path, langs, extra, rotate_ok):
    pages = pdf_pages(src)
    max_dpi = max(150, env_int("PAPIRO_OCR_DPI", 300))
    threads = max(1, env_int("PAPIRO_OCR_THREADS", min(os.cpu_count() or 1, 2)))
    with tempfile.TemporaryDirectory(prefix="papiro-ocr-") as td_name:
        td = Path(td_name)
        txt_path = td / "text.txt"
        run(["pdftotext", "-layout", "-enc", "UTF-8", src, txt_path])
        raw = txt_path.read_text(errors="replace")
        texts = raw.split("\x0c")
        texts = (texts + [""] * pages)[:pages]
        need = [p for p in range(1, pages + 1) if alnum_count(texts[p - 1]) < 20]
        out_pdf = out_prefix.with_suffix(".pdf")
        if not need:
            shutil.copyfile(src, out_pdf)
        else:
            dpis = native_dpis(src)

            def one_page(p):
                native = dpis.get(p) or max_dpi
                dpi = str(max(150, min(native, max_dpi)))
                base = td / f"p{p}"
                run(
                    [
                        "pdftoppm",
                        "-r",
                        dpi,
                        "-gray",
                        "-f",
                        str(p),
                        "-l",
                        str(p),
                        "-singlefile",
                        src,
                        base,
                    ]
                )
                img = base.with_suffix(".pgm")
                try:
                    rot = ocr_image(img, base, langs, extra, dpi, True, rotate_ok)
                    text = base.with_suffix(".txt").read_text(errors="replace")
                    return p, text, rot
                finally:
                    try:
                        img.unlink()
                    except OSError:
                        pass

            results = []
            with concurrent.futures.ThreadPoolExecutor(
                max_workers=min(threads, len(need))
            ) as pool:
                futures = [pool.submit(one_page, p) for p in need]
                for f in futures:
                    results.append(f.result())
            turns = []
            for p, text, rot in results:
                texts[p - 1] = text
                if rot:
                    turns.append((p, rot))
            layers = [str(td / f"p{p}.pdf") for p in need]
            layer = td / "layer.pdf"
            run(["qpdf", "--empty", "--pages", *layers, "--", layer])
            merged = td / "archive.pdf"
            to = "--to=" + ",".join(str(p) for p in need)
            run(["qpdf", src, "--overlay", layer, to, "--", merged])
            if turns:
                upright = td / "archive-upright.pdf"
                rot_args = [f"--rotate=+{rot}:{p}" for p, rot in turns]
                run(["qpdf", merged, *rot_args, "--", upright])
                merged = upright
            shutil.copyfile(merged, out_pdf)
        content = "\n\n".join(t.strip() for t in texts if t.strip())
        out_prefix.with_suffix(".txt").write_text(content, encoding="utf-8")


def process_image(src: Path, out_prefix: Path, langs, extra, rotate_ok):
    with tempfile.TemporaryDirectory(prefix="papiro-ocr-") as td_name:
        td = Path(td_name)
        base = td / "ocr"
        rot = ocr_image(src, base, langs, extra, None, False, rotate_ok)
        pdf = base.with_suffix(".pdf")
        if rot:
            upright = td / "ocr-upright.pdf"
            run(["qpdf", pdf, f"--rotate=+{rot}", "--", upright])
            pdf = upright
        shutil.copyfile(pdf, out_prefix.with_suffix(".pdf"))
        text = base.with_suffix(".txt").read_text(errors="replace").strip()
        out_prefix.with_suffix(".txt").write_text(text, encoding="utf-8")


def main():
    if len(sys.argv) < 3:
        print(
            "usage: ocr-tesseract.py <input> <output_prefix> [extra args...]",
            file=sys.stderr,
        )
        return 2
    src = Path(sys.argv[1])
    out_prefix = Path(sys.argv[2])
    langs = LANGS
    extra = sys.argv[3:]
    out_prefix.parent.mkdir(parents=True, exist_ok=True)
    rotate_ok = env_bool("PAPIRO_OCR_ROTATE", True) and has_osd()
    with open(src, "rb") as f:
        is_pdf = f.read(5) == b"%PDF-"
    if is_pdf:
        process_pdf(src, out_prefix, langs, extra, rotate_ok)
    else:
        process_image(src, out_prefix, langs, extra, rotate_ok)
    return 0


if __name__ == "__main__":
    sys.exit(main())
