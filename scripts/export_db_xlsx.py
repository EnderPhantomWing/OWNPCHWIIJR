#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
把 gpus_db.json / socs_db.json 的每张表导出为 Excel 工作表（含概览页）。

用法:
    python export_db_xlsx.py gpul/gpus_db.json gpul/gpus_db.xlsx
    python export_db_xlsx.py socl/socs_db.json socl/socs_db.xlsx
"""

import json
import os
import sys
from datetime import datetime

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

FONT = "阿里巴巴普惠体 2.0 55 Regular"
HEADER_FILL = "FFD966"


def sheet_title(name):
    bad = '[]:*?/\\'
    out = "".join("-" if c in bad else c for c in name)
    return out[:31]


def main(src, dst):
    data = json.load(open(src, encoding="utf-8"))
    wb = Workbook()
    ws = wb.active
    ws.title = "概览"
    ws.column_dimensions["A"].width = 26
    ws.column_dimensions["B"].width = 16
    ws.column_dimensions["C"].width = 16

    ws["A1"] = "数据库概览"
    ws["A1"].font = Font(name=FONT, size=14, bold=True, color="FFFFFF")
    ws["A1"].fill = PatternFill("solid", fgColor="1F4E79")
    ws.merge_cells("A1:C1")

    rows = [
        ("数据源", os.path.basename(src)),
        ("生成时间", datetime.now().strftime("%Y-%m-%d %H:%M:%S")),
        ("JSON 字节", os.path.getsize(src)),
        ("表数量", len(data)),
        ("总行数", sum(len(v) for v in data.values())),
    ]
    r = 3
    for k, v in rows:
        ws.cell(r, 1, k).font = Font(name=FONT, bold=True)
        ws.cell(r, 2, v)
        r += 1

    r += 1
    heads = ["表名", "行数", "字段数"]
    for i, h in enumerate(heads, start=1):
        c = ws.cell(r, i, h)
        c.font = Font(name=FONT, bold=True)
        c.fill = PatternFill("solid", fgColor=HEADER_FILL)
    r += 1
    for name, vals in data.items():
        cols = set()
        for v in vals:
            cols.update(v.keys())
        ws.cell(r, 1, name)
        ws.cell(r, 2, len(vals))
        ws.cell(r, 3, len(cols))
        r += 1

    for name, vals in data.items():
        cols = []
        for v in vals:
            for k in v:
                if k not in cols:
                    cols.append(k)
        ws2 = wb.create_sheet(sheet_title(name))
        for i, k in enumerate(cols, start=1):
            c = ws2.cell(1, i, k)
            c.font = Font(name=FONT, bold=True)
            c.fill = PatternFill("solid", fgColor=HEADER_FILL)
            c.alignment = Alignment(horizontal="center", vertical="center")
        for ri, v in enumerate(vals, start=2):
            for ci, k in enumerate(cols, start=1):
                ws2.cell(ri, ci, v.get(k))
        ws2.freeze_panes = "A2"
        ws2.auto_filter.ref = "A1:%s%d" % (get_column_letter(len(cols)), len(vals) + 1)
        for ci, k in enumerate(cols, start=1):
            width = min(max(len(k) + 2, 8), 28)
            ws2.column_dimensions[get_column_letter(ci)].width = width

    wb.save(dst)
    print("wrote", dst, os.path.getsize(dst), "bytes,", len(data), "sheets + overview")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
