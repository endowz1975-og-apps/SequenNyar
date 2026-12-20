#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
シーケンスベンチ(seqbench)のJSONエクスポートを読み込み、
FANUC/安川向けの下書きプログラムテキストを生成する。

生成結果はあくまで教示前の下書き。移動命令の座標(P[], P000など)は
現場教示前提のプレースホルダーのまま出力される。IF/LOOP等の構文は
実機の正式な構文体系と完全に一致しない場合があるため、現場での
最終確認・調整を前提とする。
"""

import json
import re
import argparse
import zipfile

FANUC = "fanuc"
YASKAWA = "yaskawa"


def load_export(path):
    # .sqnyar（Ore-Apps 共通の Nyar 形式＝ZIP）は、中の manifest.json を読む。以前の .json もそのまま読める
    if zipfile.is_zipfile(path):
        with zipfile.ZipFile(path) as z:
            names = [n for n in z.namelist() if n == "manifest.json" or re.match(r"^[^/]+/manifest\.json$", n)]
            if not names:
                raise ValueError("manifest.json が見つかりません")
            return json.loads(z.read(names[0]).decode("utf-8-sig"))
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def build_app_lookup(data, enabled_apps):
    lookup = {}
    apps_by_id = {a["id"]: a for a in data.get("apps", [])}
    for app_id in enabled_apps or []:
        app = apps_by_id.get(app_id)
        if not app:
            continue
        for ins in app.get("instructions", []):
            lookup[ins["label"]] = ins["value"]
    return lookup


def get_vendor(data, vendor_id):
    for v in data.get("vendors", []):
        if v["id"] == vendor_id:
            return v
    raise ValueError(f"vendor '{vendor_id}' not found in export")


def find_program(data, name=None):
    programs = data.get("programs", [])
    if not programs:
        raise ValueError("no programs in export")
    if name is None:
        return programs[0]
    for p in programs:
        if p["programName"] == name:
            return p
    raise ValueError(f"program '{name}' not found")


def comment_prefix(vendor_id):
    return ";" if vendor_id == FANUC else "'"


class Ctx:
    def __init__(self):
        self.lines = []

    def add(self, text, comment=None, indent=0):
        line = ("    " * indent) + text
        if comment:
            line += f"  ; {comment}"
        self.lines.append(line)


def render_move(b, vendor_id, ctx, indent):
    p = b["params"]
    line = f'{p.get("motionType", "")} {p.get("position", "")} {p.get("speed", "")}'.strip()
    ctx.add(line, p.get("note"), indent)


def render_wait(b, vendor_id, ctx, indent):
    p = b["params"]
    if vendor_id == FANUC:
        ctx.add(f'WAIT {p.get("duration", "")}', p.get("note"), indent)
    else:
        ctx.add(f'TIMER T={p.get("duration", "")}', p.get("note"), indent)


def render_handshake(b, vendor_id, ctx, indent):
    p = b["params"]
    if vendor_id == FANUC:
        ctx.add(f'{p.get("outSignal", "")}={p.get("outState", "ON")}', p.get("note"), indent)
        lbl = f'LBL_{b["id"]}_TMO'
        ctx.add(
            f'WAIT {p.get("inSignal", "")}={p.get("inState", "ON")} TIMEOUT,{lbl}',
            f'timeout {p.get("timeout", "")} (要:タイムアウト処理を{lbl}に実装)',
            indent,
        )
    else:
        ctx.add(f'DOUT {p.get("outSignal", "")} {p.get("outState", "ON")}', p.get("note"), indent)
        ctx.add(
            f'WAIT {p.get("inSignal", "")}={p.get("inState", "ON")} T={p.get("timeout", "")}',
            None,
            indent,
        )


def render_calc(b, vendor_id, ctx, indent):
    p = b["params"]
    ctx.add(f'{p.get("target", "")} = {p.get("expression", "")}', p.get("note"), indent)


def render_label(b, vendor_id, ctx, indent):
    p = b["params"]
    ctx.add(f'{p.get("name", "")}', p.get("note"), indent)


def render_jump(b, vendor_id, ctx, indent, vendor):
    p = b["params"]
    prefix = vendor["keywords"].get("jumpPrefix", "JMP ")
    ctx.add(f'{prefix}{p.get("target", "")}', p.get("note"), indent)


def render_subroutine(b, vendor_id, ctx, indent, vendor):
    p = b["params"]
    prefix = vendor["keywords"].get("callPrefix", "CALL ")
    ctx.add(f'{prefix}{p.get("name", "")}', p.get("note"), indent)


def render_multitask(b, vendor_id, ctx, indent, vendor):
    p = b["params"]
    action = p.get("action", "")
    target = p.get("target", "")
    if "開始" in action or "start" in action.lower():
        prefix = vendor["keywords"].get("taskPrefix", "RUN ")
        ctx.add(f'{prefix}{target}', p.get("note"), indent)
    else:
        note = (p.get("note") or "") + " (要:停止命令の実機構文を確認)"
        ctx.add(f'STOP {target}', note.strip(), indent)


def render_special(b, vendor_id, ctx, indent, app_lookup):
    p = b["params"]
    kind = p.get("kind", "")
    value = app_lookup.get(kind, kind)
    target = p.get("target", "")
    line = f'{value} {target}'.strip()
    ctx.add(line, p.get("note"), indent)


def render_branch(b, vendor_id, ctx, indent, vendor, app_lookup):
    p = b["params"]
    cond = p.get("condition", "")
    if vendor_id == YASKAWA:
        ctx.add(f'IF {cond} THEN', p.get("note"), indent)
        render_list(b["yes"], vendor_id, ctx, indent + 1, vendor, app_lookup)
        ctx.add("ELSE", None, indent)
        render_list(b["no"], vendor_id, ctx, indent + 1, vendor, app_lookup)
        ctx.add("ENDIF", None, indent)
    else:
        yes_lbl = f'LBL_{b["id"]}_YES'
        end_lbl = f'LBL_{b["id"]}_END'
        ctx.add(f'IF {cond} ,JMP {yes_lbl}', p.get("note"), indent)
        render_list(b["no"], vendor_id, ctx, indent, vendor, app_lookup)
        ctx.add(f'JMP {end_lbl}', None, indent)
        ctx.add(f'{yes_lbl}', None, indent)
        render_list(b["yes"], vendor_id, ctx, indent, vendor, app_lookup)
        ctx.add(f'{end_lbl}', None, indent)


def render_loop(b, vendor_id, ctx, indent, vendor, app_lookup):
    p = b["params"]
    top_lbl = f'LBL_{b["id"]}_LOOP'
    ctx.add(f'{top_lbl}', p.get("note"), indent)
    render_list(b.get("body", []), vendor_id, ctx, indent, vendor, app_lookup)
    ctx.add(
        f'JMP {top_lbl}',
        f'ループ条件: {p.get("condition", "")} (終了条件/回数は要現地調整)',
        indent,
    )


def render_list(blocks, vendor_id, ctx, indent, vendor, app_lookup):
    for b in blocks:
        t = b["type"]
        if t == "move":
            render_move(b, vendor_id, ctx, indent)
        elif t == "wait":
            render_wait(b, vendor_id, ctx, indent)
        elif t == "handshake":
            render_handshake(b, vendor_id, ctx, indent)
        elif t == "calc":
            render_calc(b, vendor_id, ctx, indent)
        elif t == "label":
            render_label(b, vendor_id, ctx, indent)
        elif t == "jump":
            render_jump(b, vendor_id, ctx, indent, vendor)
        elif t == "subroutine":
            render_subroutine(b, vendor_id, ctx, indent, vendor)
        elif t == "multitask":
            render_multitask(b, vendor_id, ctx, indent, vendor)
        elif t == "special":
            render_special(b, vendor_id, ctx, indent, app_lookup)
        elif t == "branch":
            render_branch(b, vendor_id, ctx, indent, vendor, app_lookup)
        elif t == "loop":
            render_loop(b, vendor_id, ctx, indent, vendor, app_lookup)
        else:
            ctx.add(f'; 未対応ブロック種別: {t}', None, indent)


def generate_program_text(data, program):
    vendor_id = program["vendor"]
    vendor = get_vendor(data, vendor_id)
    app_lookup = build_app_lookup(data, program.get("enabledApps"))
    ctx = Ctx()
    cp = comment_prefix(vendor_id)
    ctx.add(f'{cp} Program: {program["programName"]}  (vendor: {vendor["name"]})')
    ctx.add(f'{cp} ※移動命令の座標(P[], P000等)は現場教示前提の下書きです')
    render_list(program["root"], vendor_id, ctx, 0, vendor, app_lookup)
    return "\n".join(ctx.lines)


def main():
    ap = argparse.ArgumentParser(description="seqbench export -> draft robot program text")
    ap.add_argument("json_path", help="SequenNyar_全プログラム.sqnyar or export .json")
    ap.add_argument("--program", default=None, help="programName to convert (default: first program)")
    ap.add_argument("--out", default=None, help="output file (default: stdout)")
    args = ap.parse_args()

    data = load_export(args.json_path)
    program = find_program(data, args.program)
    text = generate_program_text(data, program)

    if args.out:
        with open(args.out, "w", encoding="utf-8") as f:
            f.write(text + "\n")
        print(f"wrote {args.out}")
    else:
        print(text)


if __name__ == "__main__":
    main()
