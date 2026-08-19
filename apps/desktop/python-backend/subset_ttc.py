#!/usr/bin/env python3
"""字域引擎 GlyphCore · TTC 子集化后端（PyInstaller 打包入口）

动作：
  --list   PATH              列出 TTC 内各 face 名称（规划阶段展开用）
  --subset PATH --face N --text "..." --out OUT --fmt sfnt|woff|woff2
                            对指定 face 子集化并输出为用户所选格式

低频调用：主进程在输入为 .ttc 时按需 spawn 一次，用完即退（非常驻）。
依赖：fontTools + brotli（已随 exe 打包，用户端无需安装）。
"""
import sys
import os
import json
import argparse


def list_faces(path):
    from fontTools.ttLib import TTCollection
    col = TTCollection(path)
    names = []
    for i, face in enumerate(col.fonts):
        try:
            nm = face["name"].getDebugName(1) or face["name"].getDebugName(4)
        except Exception:
            nm = None
        names.append(nm or f"face{i}")
    return names


def subset_face(path, face_index, text, out_path, fmt):
    from fontTools.ttLib import TTCollection
    from fontTools.subset import Subsetter, Options

    col = TTCollection(path)
    face = col.fonts[face_index]
    opt = Options()
    if text:
        ss = Subsetter(options=opt)
        ss.populate(text=text)
        ss.subset(face)
    if fmt == "woff2":
        face.flavor = "woff2"
    elif fmt == "woff":
        face.flavor = "woff"
    # fontTools save 不会自动创建父目录（JS worker 侧有 mkdirSync，这里补上）
    out_dir = os.path.dirname(out_path)
    if out_dir:
        os.makedirs(out_dir, exist_ok=True)
    face.save(out_path)
    return os.path.getsize(out_path)


def _watch_stdin_exit():
    """兜底防孤儿：父进程（Electron）退出/崩溃时 stdin 管道关闭 → EOF → 立即自杀。

    正常退出路径由主进程 taskkill /T /F 整树清理；此线程覆盖父进程被强杀/崩溃、
    before-quit 不触发的场景（OS 会关闭管道句柄，读端立刻收到 EOF）。
    仅当 --watch-stdin 时启用（Electron 桥接调用），避免终端/重定向跑脚本时误自杀。"""
    try:
        for _ in sys.stdin:
            pass
    except Exception:
        pass
    os._exit(0)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--watch-stdin", action="store_true", help="父进程退出时随管道 EOF 自杀（Electron 桥接用）")
    sub = ap.add_subparsers(dest="cmd", required=True)

    p_list = sub.add_parser("list")
    p_list.add_argument("path")

    p_sub = sub.add_parser("subset")
    p_sub.add_argument("path")
    p_sub.add_argument("--face", type=int, required=True)
    p_sub.add_argument("--text", default="")
    p_sub.add_argument("--out", required=True)
    p_sub.add_argument("--fmt", choices=["sfnt", "woff", "woff2"], default="sfnt")

    args = ap.parse_args()

    if args.watch_stdin:
        import threading

        # 必须在做任何工作前启动；daemon 线程不阻塞正常退出
        threading.Thread(target=_watch_stdin_exit, daemon=True).start()

    try:
        if args.cmd == "list":
            print(json.dumps({"ok": True, "faces": list_faces(args.path)}))
        else:
            size = subset_face(args.path, args.face, args.text, args.out, args.fmt)
            print(json.dumps({"ok": True, "compressed_size": size}))
    except Exception as e:
        print(json.dumps({"ok": False, "error": str(e)}))
        sys.exit(1)


if __name__ == "__main__":
    main()
