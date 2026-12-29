# -*- coding: utf-8 -*-
"""更新 云景AI插件.exe 的 RT_VERSION 版本资源（文件属性里的产品名/说明/版权/版本）。
用法：python 更新EXE版本信息.py "路径\云景AI插件.exe"
只改版本资源，不碰图标/代码/签名；修改前请确保程序已退出。
"""
import ctypes
import os
import struct
import sys
from ctypes import wintypes

RT_VERSION = 16
VERSION_LANG = 1033
VERSION_ID = 1

FIELDS = [
    ("CompanyName", "云景工作室（原作：橙子是oranG）"),
    ("FileDescription", "云景AI插件"),
    ("FileVersion", "1.0.6"),
    ("InternalName", "云景AI插件"),
    ("LegalCopyright", "由橙AIper魔改 © 2026 云景工作室 · 原版 © 2026 橙子是oranG"),
    ("OriginalFilename", "云景AI插件.exe"),
    ("ProductName", "云景AI插件"),
    ("ProductVersion", "1.0.6"),
    ("Comments", "由橙AIper魔改而来，专门用于云景系列适配；感谢橙子，感谢所有模型与开源。"),
    ("SquirrelAwareVersion", "1"),
]


def _pad4(buf: bytearray) -> None:
    while len(buf) % 4:
        buf.append(0)


def _node(key: str, value: bytes, value_len: int, node_type: int, children: bytes = b"") -> bytes:
    kb = key.encode("utf-16le") + b"\x00\x00"
    out = bytearray(b"\x00" * 6 + kb)
    _pad4(out)
    out += value
    if children:
        _pad4(out)
        out += children
    _pad4(out)
    struct.pack_into("<HHH", out, 0, len(out), value_len, node_type)
    return bytes(out)


def build_version_info(entries) -> bytes:
    strings = b"".join(
        _node(k, v.encode("utf-16le") + b"\x00\x00", len(v) + 1, 1)
        for k, v in entries
    )
    table = _node("040904b0", b"", 0, 1, strings)
    string_file_info = _node("StringFileInfo", b"", 0, 1, table)
    var = _node("Translation", struct.pack("<HH", 0x0409, 0x04B0), 4, 0)
    var_file_info = _node("VarFileInfo", b"", 0, 1, var)
    fixed = struct.pack(
        "<13I",
        0xFEEF04BD,
        0x00010000,
        (1 << 16) | 0,
        (6 << 16) | 0,
        (1 << 16) | 0,
        (6 << 16) | 0,
        0x3F,
        0,
        0x40004,
        1,
        0,
        0,
        0,
    )
    return _node("VS_VERSION_INFO", fixed, len(fixed), 0, string_file_info + var_file_info)


def patch(exe_path: str) -> None:
    if not os.path.isfile(exe_path):
        raise FileNotFoundError(exe_path)
    blob = build_version_info(FIELDS)
    k32 = ctypes.WinDLL("kernel32", use_last_error=True)
    k32.BeginUpdateResourceW.argtypes = [wintypes.LPCWSTR, wintypes.BOOL]
    k32.BeginUpdateResourceW.restype = wintypes.HANDLE
    k32.UpdateResourceW.argtypes = [
        wintypes.HANDLE,
        ctypes.c_void_p,
        ctypes.c_void_p,
        wintypes.WORD,
        ctypes.c_void_p,
        wintypes.DWORD,
    ]
    k32.UpdateResourceW.restype = wintypes.BOOL
    k32.EndUpdateResourceW.argtypes = [wintypes.HANDLE, wintypes.BOOL]
    k32.EndUpdateResourceW.restype = wintypes.BOOL

    h = k32.BeginUpdateResourceW(exe_path, False)
    if not h:
        raise OSError("BeginUpdateResource 失败，错误码 %d" % ctypes.get_last_error())
    buf = ctypes.create_string_buffer(blob, len(blob))
    if not k32.UpdateResourceW(h, ctypes.c_void_p(RT_VERSION), ctypes.c_void_p(VERSION_ID), VERSION_LANG, buf, len(blob)):
        err = ctypes.get_last_error()
        k32.EndUpdateResourceW(h, True)
        raise OSError("UpdateResource 失败，错误码 %d" % err)
    if not k32.EndUpdateResourceW(h, False):
        raise OSError("EndUpdateResource 失败，错误码 %d" % ctypes.get_last_error())


if __name__ == "__main__":
    if len(sys.argv) != 2:
        print("用法: python 更新EXE版本信息.py <exe路径>")
        sys.exit(2)
    patch(sys.argv[1])
    print("版本资源已更新:", sys.argv[1], "（%d 字节）" % len(build_version_info(FIELDS)))