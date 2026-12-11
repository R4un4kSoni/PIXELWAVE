#!/usr/bin/env bash
# PIXELWAVE developer checks: syntax + unit tests.
set -euo pipefail
cd "$(dirname "$0")/.."

echo "== syntax =="
for file in frontend/src/*.js frontend/src/themes/*.js; do
  node --check "$file"
done
python3 -m py_compile backend/*.py backend/*/*.py platforms/*.py

echo "== frontend tests =="
node --test tests/

echo "== backend tests =="
python3 -m unittest discover -s tests -p 'test_*.py'

echo "all checks passed"
