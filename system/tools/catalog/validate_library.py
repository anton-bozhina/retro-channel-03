#!/usr/bin/env python3
"""Validate the library without writing any files."""
import sys

from .build_catalog import main

if __name__ == "__main__":
    sys.argv.append("--check")
    sys.exit(main())
