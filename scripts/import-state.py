#!/usr/bin/env python3
"""Import a LiDAR QA/QC state snapshot into a running backend.

The input can be either:
- a plain snapshot with top-level tables, or
- the browser backup format with a top-level "tables" object.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any, Dict
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


def load_snapshot(path: Path) -> Dict[str, Any]:
    data = json.loads(path.read_text(encoding='utf-8'))
    if isinstance(data, dict) and isinstance(data.get('tables'), dict):
        return data['tables']
    if isinstance(data, dict):
        return data
    raise ValueError('Snapshot file must contain a JSON object.')


def main() -> int:
    parser = argparse.ArgumentParser(description='Import a LiDAR QA/QC snapshot into the backend state API.')
    parser.add_argument('snapshot', type=Path, help='Path to a JSON snapshot or browser backup file.')
    parser.add_argument(
        '--backend-url',
        default='http://127.0.0.1:8000/api/state',
        help='Backend state endpoint URL (default: http://127.0.0.1:8000/api/state)',
    )
    args = parser.parse_args()

    try:
        snapshot = load_snapshot(args.snapshot)
    except Exception as exc:
        print(f'Could not read snapshot: {exc}', file=sys.stderr)
        return 1

    payload = json.dumps(snapshot).encode('utf-8')
    request = Request(
        args.backend_url,
        data=payload,
        method='PUT',
        headers={'Content-Type': 'application/json'},
    )

    try:
        with urlopen(request) as response:
            body = response.read().decode('utf-8')
            print(body or 'Snapshot imported successfully.')
            return 0
    except HTTPError as exc:
        print(f'Backend rejected the snapshot: HTTP {exc.code} {exc.reason}', file=sys.stderr)
        detail = exc.read().decode('utf-8', errors='replace')
        if detail:
            print(detail, file=sys.stderr)
        return 1
    except URLError as exc:
        print(f'Could not reach backend: {exc.reason}', file=sys.stderr)
        return 1


if __name__ == '__main__':
    raise SystemExit(main())
