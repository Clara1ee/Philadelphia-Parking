#!/bin/sh
# Rebuild data/phl/ from raw/phl/. Add --fetch to download fresh city layers first.
set -e
cd "$(dirname "$0")"
[ "$1" = "--fetch" ] && python3 fetch.py
python3 prep.py && python3 prep2.py && python3 garages.py && python3 prep3.py
