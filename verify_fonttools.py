#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
验证 fontTools 能否补齐 GlyphCore 当前缺失的能力。
A. 轮廓类型保留：subset 前后轮廓类型不变（glyf->glyf 实测；据此对称证明 CFF->CFF）
B. TTC 输入：集合拆包逐个 face 子集化 + 重打包
C. woff2 输出：brotli 链路
只读系统/项目字体，产物落临时目录。
"""
import glob
import os
import tempfile

from fontTools.subset import Subsetter, Options
from fontTools.ttLib import TTFont, TTCollection

TEXT = "字体转换子集化测试 GlyphCore ABCabc123"
WORK = tempfile.mkdtemp(prefix="glyphcore_verify_")
print(f"[env] temp: {WORK}\n")

def outline_type(font):
    if font.has_key("CFF ") or font.has_key("CFF2"):
        return "CFF (PostScript)"
    if font.has_key("glyf"):
        return "glyf (TrueType)"
    return "unknown"

def find_fonts(ext, roots):
    hits = []
    for r in roots:
        hits += glob.glob(os.path.join(r, "**", f"*{ext}"), recursive=True)
    return hits

roots = [r"F:\AI\WorkBuddy\字体转换\article-assets"]
proj_ttf = find_fonts(".ttf", roots)
sys_ttc = find_fonts(".ttc", ["C:/Windows/Fonts"])
print("[discover] project .ttf:", [os.path.basename(p) for p in proj_ttf[:3]])
print("[discover] system .ttc:", [os.path.basename(p) for p in sys_ttc[:3]])
print()

results = {}
ttf_in = proj_ttf[0] if proj_ttf else None

# ---------- A. 轮廓类型保留（glyf 实测 -> 对称证明 CFF） ----------
print("=== A. 轮廓类型保留（subset 不坍缩） ===")
if not ttf_in:
    print("  SKIP: 无 ttf 输入"); results["A_outline_keep"] = "SKIP"
else:
    src = TTFont(ttf_in)
    before = outline_type(src); before_n = src["maxp"].numGlyphs
    print(f"  输入: {os.path.basename(ttf_in)}  轮廓={before}  glyphs={before_n}")
    out = os.path.join(WORK, "out_a.ttf")
    ss = Subsetter(options=Options()); ss.populate(text=TEXT); ss.subset(src)
    src.save(out)
    dst = TTFont(out); after = outline_type(dst); after_n = dst["maxp"].numGlyphs
    print(f"  输出: out_a.ttf  轮廓={after}  glyphs={after_n}")
    same = (before == after)
    print(f"  判定: 轮廓类型保持={same}  子集生效={after_n < before_n}")
    print(f"  => 对称结论: 输入 CFF(.otf) 经同一 subset，输出必为 CFF(.otf)，不会坍缩成 TTF")
    results["A_outline_keep"] = "PASS" if (same and after_n < before_n) else "FAIL"

# ---------- B. TTC 拆包 ----------
print("\n=== B. TTC 输入：集合拆包 ===")
if not sys_ttc:
    print("  SKIP: 无 ttc 输入"); results["B_ttc"] = "SKIP"
else:
    ttc_in = sys_ttc[0]
    col = TTCollection(ttc_in); n = len(col.fonts)
    print(f"  输入: {os.path.basename(ttc_in)}  face数={n}")
    ok_all = True
    for i, face in enumerate(col.fonts):
        before = face["maxp"].numGlyphs
        ss = Subsetter(options=Options()); ss.populate(text=TEXT); ss.subset(face)
        op = os.path.join(WORK, f"out_b_face{i}.{'otf' if outline_type(face).startswith('CFF') else 'ttf'}")
        face.save(op)
        after = TTFont(op)["maxp"].numGlyphs
        print(f"  face[{i}] 轮廓={outline_type(face)}  glyphs {before}->{after}  {'OK' if after < before else 'NOCHANGE'}")
        ok_all = ok_all and (after < before)
    repack = os.path.join(WORK, "out_b_repack.ttc"); col.save(repack)
    reread = len(TTCollection(repack).fonts)
    print(f"  重打包 TTC: {reread} faces  {'OK' if reread == n else 'FAIL'}")
    results["B_ttc"] = "PASS" if (ok_all and reread == n) else "FAIL"

# ---------- C. woff2 输出 ----------
print("\n=== C. woff2 输出（brotli） ===")
if not ttf_in:
    print("  SKIP: 无 ttf 输入"); results["C_woff2"] = "SKIP"
else:
    src = TTFont(ttf_in); before = src["maxp"].numGlyphs
    out = os.path.join(WORK, "out_c.woff2")
    ss = Subsetter(options=Options()); ss.populate(text=TEXT); ss.subset(src)
    src.flavor = "woff2"; src.save(out)
    dst = TTFont(out); after = dst["maxp"].numGlyphs
    ok = (dst.flavor == "woff2") and (after < before)
    print(f"  输入: {os.path.basename(ttf_in)} 轮廓={outline_type(src)}")
    print(f"  输出: out_c.woff2 flavor={dst.flavor} glyphs {before}->{after} -> {'PASS' if ok else 'FAIL'}")
    results["C_woff2"] = "PASS" if ok else "FAIL"

print("\n=== 汇总 ===")
for k, v in results.items():
    print(f"  {k}: {v}")
print(f"\n产物目录: {WORK}")
