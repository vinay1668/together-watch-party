#!/usr/bin/env python3
"""Compatibility entry point: the UI now lives in the embedded sidebar."""
import asyncio
from sidebar import main
if __name__=='__main__':asyncio.run(main())
