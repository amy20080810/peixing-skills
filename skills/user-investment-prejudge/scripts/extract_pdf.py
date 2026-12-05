# -*- coding: utf-8 -*-
"""
extract_pdf.py —— 地块 PDF 文本提取（WorkBuddy 可运行版）
依赖：pdfplumber（受管 python venv 内安装）
用法：
  python extract_pdf.py                      # 提取脚本同目录下所有 *.pdf
  python extract_pdf.py a.pdf b.pdf         # 提取指定文件
输出：每个 PDF 生成同名的 _extracted.txt
"""
import sys
import os
import glob

try:
    import pdfplumber
except ImportError:
    print("[ERROR] 缺少 pdfplumber，请先执行：")
    print(r"C:\Users\Administrator\.workbuddy\binaries\python\envs\default\Scripts\pip install pdfplumber")
    sys.exit(1)


def extract(path):
    out = path[:-4] + "_extracted.txt" if path.lower().endswith(".pdf") else path + "_extracted.txt"
    with pdfplumber.open(path) as pdf:
        texts = []
        for i, page in enumerate(pdf.pages):
            txt = page.extract_text() or ""
            texts.append(f"--- 第 {i+1} 页 ---\n" + txt)
    with open(out, "w", encoding="utf-8") as f:
        f.write("\n\n".join(texts))
    print(f"[OK] {path} -> {out} ({len(texts)} 页)")
    return out


if __name__ == "__main__":
    if len(sys.argv) > 1:
        files = [a for a in sys.argv[1:] if a.lower().endswith(".pdf")]
    else:
        files = glob.glob("*.pdf")
    if not files:
        print("未找到 PDF 文件。")
        sys.exit(0)
    for fpath in files:
        extract(fpath)
