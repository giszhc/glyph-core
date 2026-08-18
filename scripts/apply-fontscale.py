#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
将 styles/*.css 中所有写死的 font-size: Npx 替换为 variables.css 定义的 --fs-* 比例变量。
规则：
  - 低于 12px 的统一抬到 12px (--fs-100) 下限
  - 12px -> --fs-100
  - 13px -> --fs-200
  - 14/15px -> --fs-300 (正文)
  - 16/17px -> --fs-400 (引导/次级标题)
  - 18px -> --fs-500 (区块标题)
  - 22px -> --fs-600 (标题)
  - 26px -> --fs-700 (大标题)
  - 28px -> --fs-800 (展示标题)
off-scale 值向下取整到最近的刻度（同时贴合语义：22/26 为标题类）。
"""
import re
import os

STYLES_DIR = os.path.join(
    os.path.dirname(__file__), "..",
    "apps/desktop/src/renderer/src/styles"
)

# 刻度映射表 (px -> 变量名)
SCALE = {
    10: "--fs-100",
    11: "--fs-100",
    11.5: "--fs-100",
    12: "--fs-100",
    13: "--fs-200",
    14: "--fs-300",
    15: "--fs-300",
    16: "--fs-400",
    17: "--fs-400",
    18: "--fs-500",
    22: "--fs-600",
    26: "--fs-700",
    28: "--fs-800",
}

# 兜底：未知 px 值向下取整到最近刻度
ORDERED = sorted(SCALE.keys())

def resolve(value: float) -> str:
    if value in SCALE:
        return SCALE[value]
    # 向下取整到 <= value 的最大刻度；若比最小还小则用下限
    chosen = ORDERED[0]
    for k in ORDERED:
        if k <= value:
            chosen = k
        else:
            break
    return SCALE[chosen]

pat = re.compile(r"font-size:\s*(\d+(?:\.\d+)?)px")

def replace(m: re.Match) -> str:
    val = float(m.group(1))
    var = resolve(val)
    return f"font-size: var({var})"

files = ["global.css", "compress.css", "settings.css", "history.css", "about.css"]
total = 0
for fn in files:
    path = os.path.join(STYLES_DIR, fn)
    with open(path, "r", encoding="utf-8") as f:
        src = f.read()
    new, n = pat.subn(replace, src)
    total += n
    if n:
        with open(path, "w", encoding="utf-8") as f:
            f.write(new)
    print(f"{fn}: {n} 处替换")
print(f"合计替换 {total} 处")
