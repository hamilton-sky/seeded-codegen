"""Shim: the screenshot tool moved to tools/screenshots.py (the finish gate's own package).

Same arguments, same exit codes: `STEPPER_PYTHON trial/screenshots.py <appDir> <baseUrl> <outDir> [...]` still works,
and importing this module gives the moved one's names. Run `tools/screenshots.py --help` for the usage.
"""
import importlib.util
import os
import sys

_TARGET = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "tools", "screenshots.py")
_spec = importlib.util.spec_from_file_location("screenshots_tool", _TARGET)
_module = importlib.util.module_from_spec(_spec)
sys.modules["screenshots_tool"] = _module
_spec.loader.exec_module(_module)
globals().update({k: v for k, v in vars(_module).items() if not k.startswith("__")})

if __name__ == "__main__":
    sys.exit(_module.main(sys.argv[1:]))
