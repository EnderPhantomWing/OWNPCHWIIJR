#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
iJR Software 系列 App 数据库解密工具（CPU-L / GPU-L / SoC-L 通用）
支持「在线下载后解密」与「离线文件解密」两种模式。

加密方案（三款 App 完全相同，仅密钥材料随包名变化）:
    h    = md5(包名) 的小写十六进制串（32 字符）
    key  = h 的 ASCII 字节（32 字节 -> AES-256）
    iv[j]= h[31 - 2*j] 的 ASCII 字节（j = 0..15）
    Cipher.getInstance("AES/CFB8/NoPadding")，DECRYPT_MODE
    明文 = ZIP（单条目），条目名随 App 不同：cpus_db / gpus_db / socs_db

已知包名与派生参数:
    com.ijsoft.cpul  key=4819cb0ccc29370ab10c29c5ed289b90  iv=0b8d59c1a79ccb98  entry=cpus_db
    com.ijsoft.gpul  key=28276d00282bb90ec1c965f9b87bc7c6  iv=67b89591e9b80d78  entry=gpus_db
    com.ijsoft.socl  key=c82d94dd1742e740a0d3c28b2c1acc28  iv=8cacb2300727d4d8  entry=socs_db

用法:
    # 在线：自动读清单 -> 下载 -> 解密
    #   线上文件损坏时自动回退到同目录 APK 的 assets/assets（可用 --no-fallback 关闭）
    python decrypt_ijr_db.py --app cpul
    python decrypt_ijr_db.py --app gpul -o gpus_db.json

    # 离线：本地已下载的密文（自动探测包名）
    python decrypt_ijr_db.py gpul/gpus
    python decrypt_ijr_db.py socl/socs -p com.ijsoft.socl -o socs_db.json

    # 输出：<out> 为原始 JSON；默认同时写出 <out>_formatted.json（2 空格缩进、CRLF）
    # 指定 --indent 0 可只输出原始 JSON；--apk 可指定回退用 APK
"""

import argparse
import hashlib
import io
import json
import os
import sys
import urllib.request
import zipfile

KNOWN_PACKAGES = (
    "com.ijsoft.cpul",
    "com.ijsoft.gpul",
    "com.ijsoft.socl",
)

# 管道/重定向输出时统一 UTF-8，避免 Windows 控制台乱码
try:
    if not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

# 包名 -> ZIP 内条目名（仅用于提示；实际取第一个 entry）
ENTRY_HINT = {
    "com.ijsoft.cpul": "cpus_db",
    "com.ijsoft.gpul": "gpus_db",
    "com.ijsoft.socl": "socs_db",
}

# app 简称 -> (包名, 数据库简称, 在线清单地址)
APPS = {
    "cpul": ("com.ijsoft.cpul", "cpus", "https://www.ijrsoftware.com/json/db_cpus.json"),
    "gpul": ("com.ijsoft.gpul", "gpus", "https://www.ijrsoftware.com/json/db_gpus.json"),
    "socl": ("com.ijsoft.socl", "socs", "https://www.ijrsoftware.com/json/db_socs.json"),
}


def http_get(url, timeout=120):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    return urllib.request.urlopen(req, timeout=timeout).read()


# ---------------------------------------------------------------- key / iv
def derive_key_iv(package: str):
    hexdigest = hashlib.md5(package.encode("utf-8")).hexdigest()
    key = hexdigest.encode("ascii")
    iv = bytes(ord(hexdigest[31 - 2 * j]) for j in range(16))
    return key, iv


# ---------------------------------------------------------------- AES-CFB8
def cfb8_decrypt(key: bytes, iv: bytes, data: bytes, quiet: bool = False) -> bytes:
    try:
        from Crypto.Cipher import AES as _AES
        return _AES.new(key, _AES.MODE_CFB, iv=iv, segment_size=8).decrypt(data)
    except Exception:
        pass
    try:
        from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
        d = Cipher(algorithms.AES(key), modes.CFB8(iv)).decryptor()
        return d.update(data) + d.finalize()
    except Exception:
        pass
    if not quiet:
        sys.stderr.write("[!] 未找到 pycryptodome/cryptography，使用内置纯 Python AES（较慢）\n")
    return _pure_cfb8_decrypt(key, iv, data)


# ------------------------------------------------- 纯 Python AES-256 后备
_SBOX = bytes.fromhex(
    "637c777bf26b6fc53001672bfed7ab76ca82c97dfa5947f0add4a2af9ca472c0"
    "b7fd9326363ff7cc34a5e5f171d8311504c723c31896059a071280e2eb27b275"
    "09832c1a1b6e5aa0523bd6b329e32f8453d100ed20fcb15b6acbbe394a4c58cf"
    "d0efaafb434d338545f9027f503c9fa851a3408f929d38f5bcb6da2110fff3d2"
    "cd0c13ec5f974417c4a77e3d645d197360814fdc222a908846eeb814de5e0bdb"
    "e0323a0a4906245cc2d3ac629195e479e7c8376d8dd54ea96c56f4ea657aae08"
    "ba78252e1ca6b4c6e8dd741f4bbd8b8a703eb5664803f60e613557b986c11d9e"
    "e1f8981169d98e949b1e87e9ce5528df8ca1890dbfe6426841992d0fb054bb16"
)
_RCON = (0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40, 0x80, 0x1b, 0x36)


def _xtime(a):
    a <<= 1
    return (a ^ 0x11B) & 0xFF if a & 0x100 else a


def _mul(a, b):
    r = 0
    while b:
        if b & 1:
            r ^= a
        a, b = _xtime(a), b >> 1
    return r


class _AES256:
    def __init__(self, key):
        self.nk, self.nr = 8, 14
        w = [list(key[i * 4:i * 4 + 4]) for i in range(self.nk)]
        for i in range(self.nk, 60):
            t = list(w[i - 1])
            if i % self.nk == 0:
                t = t[1:] + t[:1]
                t = [_SBOX[x] for x in t]
                t[0] ^= _RCON[i // self.nk - 1]
            elif i % self.nk == 4:
                t = [_SBOX[x] for x in t]
            w.append([w[i - self.nk][j] ^ t[j] for j in range(4)])
        self.rk = w

    def encrypt_block(self, blk):
        s = [[blk[r + 4 * c] for c in range(4)] for r in range(4)]
        self._ark(s, 0)
        for rnd in range(1, self.nr):
            s = [[_SBOX[s[r][c]] for c in range(4)] for r in range(4)]
            for r in range(1, 4):
                s[r] = s[r][r:] + s[r][:r]
            m = [[0] * 4 for _ in range(4)]
            for c in range(4):
                m[0][c] = _mul(s[0][c], 2) ^ _mul(s[1][c], 3) ^ s[2][c] ^ s[3][c]
                m[1][c] = s[0][c] ^ _mul(s[1][c], 2) ^ _mul(s[2][c], 3) ^ s[3][c]
                m[2][c] = s[0][c] ^ s[1][c] ^ _mul(s[2][c], 2) ^ _mul(s[3][c], 3)
                m[3][c] = _mul(s[0][c], 3) ^ s[1][c] ^ s[2][c] ^ _mul(s[3][c], 2)
            s = m
            self._ark(s, 4 * rnd)
        s = [[_SBOX[s[r][c]] for c in range(4)] for r in range(4)]
        for r in range(1, 4):
            s[r] = s[r][r:] + s[r][:r]
        self._ark(s, 4 * self.nr)
        return bytes(s[r][c] for c in range(4) for r in range(4))

    def _ark(self, s, off):
        for c in range(4):
            for r in range(4):
                s[r][c] ^= self.rk[off + c][r]


def _pure_cfb8_decrypt(key, iv, data):
    aes = _AES256(key)
    reg = bytearray(iv)
    out = bytearray(len(data))
    for i, b in enumerate(data):
        out[i] = b ^ aes.encrypt_block(bytes(reg))[0]
        reg = reg[1:] + bytes([b])
    return bytes(out)


# ---------------------------------------------------------------- 探测
def probe(package, head):
    key, iv = derive_key_iv(package)
    return cfb8_decrypt(key, iv, head, quiet=True) == b"PK\x03\x04"


# ---------------------------------------------------------------- 工具
def find_apk(package, search_dirs):
    """在候选目录里找文件名包含包名的 APK。"""
    pkg = package.lower()
    for d in search_dirs:
        if not d or not os.path.isdir(d):
            continue
        for fn in sorted(os.listdir(d)):
            low = fn.lower()
            if low.endswith(".apk") and pkg in low:
                return os.path.join(d, fn)
    return None


def read_apk_asset(apk_path):
    with zipfile.ZipFile(apk_path) as z:
        return z.read("assets/assets")


def save_outputs(payload, out, indent):
    """写原始 JSON；indent>0 时再写一份格式化 JSON（2 空格、CRLF、不转义）。"""
    open(out, "wb").write(payload)
    outs = [out]
    if indent:
        obj = json.loads(payload.decode("utf-8"))
        text = json.dumps(obj, ensure_ascii=False, indent=indent).replace("\n", "\r\n")
        fmt = os.path.splitext(out)[0] + "_formatted.json"
        open(fmt, "wb").write(text.encode("utf-8"))
        outs.append(fmt)
    return outs


def extract_payload(plain):
    z = zipfile.ZipFile(io.BytesIO(plain))
    name = z.namelist()[0]
    return name, z.read(name)


def _report(name, payload, outs, matched, extra=""):
    js = json.loads(payload.decode("utf-8"))
    print("package  : %s" % matched)
    print("zip entry: %s (%d bytes)" % (name, len(payload)))
    for p in outs:
        print("json out : %s (%d bytes)" % (p, os.path.getsize(p)))
    print("tables   : %s" % ", ".join("%s(%d)" % (k, len(v)) for k, v in js.items()))
    if extra:
        print(extra)


# ---------------------------------------------------------------- 解密主流程
def decrypt_and_save(blob, packages, out, zip_path=None, indent=2, online=False,
                     apk_hint=None, search_dirs=(), fallback=True):
    print("cipher   : %d bytes" % len(blob))

    matched = None
    for pkg in packages:
        key, iv = derive_key_iv(pkg)
        hit = probe(pkg, blob[:4])
        print("  %-16s key=%s iv=%s  %s"
              % (pkg, key.decode(), iv.decode(), "命中" if hit else "不匹配"))
        if hit:
            matched = pkg
            break
    if not matched:
        sys.stderr.write("[!] 所有候选包名都无法解密该文件；请用 -p 指定正确包名\n")
        return 1

    key, iv = derive_key_iv(matched)
    plain = cfb8_decrypt(key, iv, blob)
    if not plain.startswith(b"PK\x03\x04"):
        sys.stderr.write("[!] 解密结果不是 ZIP\n")
        return 1
    if zip_path:
        open(zip_path, "wb").write(plain)

    try:
        name, payload = extract_payload(plain)
    except Exception as e:
        sys.stderr.write("[!] 下载/本地文件损坏，ZIP 无法解压（%s: %s）\n" % (type(e).__name__, e))
        sys.stderr.write("    密钥正确（文件头已解出 PK），但压缩流已损坏；App 的 ZipInputStream 同样读不出来。\n")
        if not fallback:
            return 2
        apk = apk_hint or find_apk(matched, search_dirs)
        if not apk:
            sys.stderr.write("    未找到可回退的 APK；请把该 App 的 APK 放到同目录，或用 --apk 指定。\n")
            return 2
        try:
            asset = read_apk_asset(apk)
            key2, iv2 = derive_key_iv(matched)
            plain2 = cfb8_decrypt(key2, iv2, asset)
            name, payload = extract_payload(plain2)
        except Exception as e2:
            sys.stderr.write("[!] 回退 APK 内置库失败（%s: %s）\n" % (type(e2).__name__, e2))
            return 2
        outs = save_outputs(payload, out, indent)
        print("fallback : %s -> assets/assets (%d bytes)" % (apk, len(asset)))
        _report(name, payload, outs, matched)
        print("WARNING  : 线上库损坏，本次输出的是 APK 内置库（发布时快照，可能不是最新数据）")
        return 0

    outs = save_outputs(payload, out, indent)
    _report(name, payload, outs, matched)
    return 0


# ---------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser(description="iJR Software 数据库解密（在线下载 / 离线文件，损坏时自动回退 APK 内置库）")
    ap.add_argument("file", nargs="?", help="离线模式：加密的数据库文件（如 gpul/gpus）")
    ap.add_argument("-a", "--app", choices=sorted(APPS),
                    help="在线模式：cpul / gpul / socl，自动读取清单并下载")
    ap.add_argument("--url", help="在线模式下手动指定下载地址（覆盖清单中的 url）")
    ap.add_argument("-p", "--package", action="append", metavar="PKG",
                    help="指定包名，可重复；离线默认依次尝试 " + ", ".join(KNOWN_PACKAGES))
    ap.add_argument("-o", "--out", help="原始 JSON 输出（默认 <db>_db.json）")
    ap.add_argument("--indent", type=int, default=2,
                    help="格式化 JSON 的缩进；同时输出 <out>_formatted.json（0=只输出原始 JSON）")
    ap.add_argument("--zip", help="保存解密后的中间 ZIP")
    ap.add_argument("--apk", help="回退用的 APK 路径（默认自动在同目录/App 目录查找）")
    ap.add_argument("--no-fallback", action="store_true", help="ZIP 损坏时直接报错，不回退 APK 内置库")
    args = ap.parse_args()

    if not args.file and not args.app:
        ap.error("请指定离线文件，或用 --app 选择在线下载（cpul / gpul / socl）")

    here = os.path.dirname(os.path.abspath(__file__))
    search_dirs = []

    if args.app:
        pkg, db, manifest_url = APPS[args.app]
        packages = list(dict.fromkeys((args.package or []) + [pkg]
                                      + [p for p in KNOWN_PACKAGES if p != pkg]))
        search_dirs = [args.app, os.path.join(os.getcwd(), args.app),
                       os.getcwd(), os.path.join(here, args.app), here]
        try:
            manifest = json.loads(http_get(manifest_url))
            print("manifest : %s" % json.dumps(manifest, ensure_ascii=False))
        except Exception as e:
            sys.stderr.write("[!] 读取清单失败：%s: %s\n" % (type(e).__name__, e))
            return 1

        url = (args.url or manifest.get("url") or "").replace("http://", "https://", 1)
        if not url:
            sys.stderr.write("[!] 清单中没有 url，可用 --url 手动指定\n")
            return 1
        try:
            blob = http_get(url)
        except Exception as e:
            sys.stderr.write("[!] 下载失败：%s: %s\n" % (type(e).__name__, e))
            return 1
        print("download : %s (%d bytes, sha256 %s)"
              % (url, len(blob), hashlib.sha256(blob).hexdigest()[:16]))
        if manifest.get("size") and manifest["size"] != len(blob):
            print("note     : 清单 size=%s 与实际 %d 不一致（清单字段为陈旧值）"
                  % (manifest["size"], len(blob)))
        out = args.out or ("%s_db.json" % db)
    else:
        if not os.path.exists(args.file):
            sys.stderr.write("[!] 文件不存在：%s\n" % args.file)
            return 1
        blob = open(args.file, "rb").read()
        print("input    : %s (%d bytes)" % (args.file, len(blob)))
        packages = list(dict.fromkeys(args.package or KNOWN_PACKAGES))
        out = args.out or (os.path.splitext(args.file)[0] + "_db.json")
        d = os.path.dirname(os.path.abspath(args.file))
        search_dirs = [d, os.path.dirname(d), os.getcwd(), here]

    return decrypt_and_save(blob, packages, out, args.zip, args.indent,
                            online=bool(args.app), apk_hint=args.apk,
                            search_dirs=search_dirs, fallback=not args.no_fallback)


if __name__ == "__main__":
    sys.exit(main())
