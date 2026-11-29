"""Child process: compile one Typst file with the root locked to a directory we created.

Usage: python -m app.typst_worker ROOT INPUT OUTPUT   (INPUT/OUTPUT are relative to ROOT)
"""
from __future__ import annotations

import json
import sys
from pathlib import Path


def main() -> int:
    import typst

    root = Path(sys.argv[1]).resolve()
    src, dst = root / sys.argv[2], root / sys.argv[3]
    inputs = json.loads((root / "inputs.json").read_text(encoding="utf-8"))
    try:
        # Tagged PDF (typst default) with title, language and image alt text. PDF/UA-1 conformance is not
        # requested: Typst then demands alt text on every equation, which we cannot attach via pandoc.
        typst.compile(str(src), output=str(dst), root=str(root), format="pdf", sys_inputs=inputs)
    except Exception as e:  # noqa: BLE001
        print(str(e).strip() or "typst error", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
