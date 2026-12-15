"""Shared paths for the Philadelphia build. Run every stage from the repository root."""
import os
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
RAW = os.path.join(ROOT, 'raw', 'phl') + os.sep
WORK = os.path.join(ROOT, 'build', 'phl', 'work') + os.sep
OUT = os.path.join(ROOT, 'data', 'phl') + os.sep
for p in (RAW, WORK, OUT):
    os.makedirs(p, exist_ok=True)
