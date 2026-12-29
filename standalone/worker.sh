#!/bin/bash
set -eu
.native/venv/bin/pyinstaller --noconfirm --clean --paths doc-worker --distpath .native/runtime --specpath .native --workpath .native/build --name jobs --collect-all docx --exclude-module pymupdf --exclude-module pytesseract --exclude-module PIL standalone/jobs.py
