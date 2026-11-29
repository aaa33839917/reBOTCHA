#!/usr/bin/env python3
"""reBOTCHA 托管服务 —— 对外只暴露一个脚本地址，接入方不需要复制任何文件。

    http://<host>:3099/v1/api.js        组件本体（唯一来源，改这里所有接入方同步生效）
    http://<host>:3099/v1/api.js?render=explicit&onload=fn   显式渲染模式
    http://<host>:3099/                示例页
    http://<host>:3099/demo/           嵌入式演示（宿主页面带脏 CSS）
    http://<host>:3099/integration/    "第三方项目接入"示例：只引用 URL
    http://<host>:3099/healthz         健康检查

用法：
    python3 serve.py --port 3099
"""

import argparse
import hashlib
import os
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs, unquote

BASE = os.path.dirname(os.path.abspath(__file__))
WIDGET = os.path.join(BASE, "v1", "api.js")

ROUTES = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/index.html": ("index.html", "text/html; charset=utf-8"),
    "/embed-demo.html": ("embed-demo.html", "text/html; charset=utf-8"),
    "/integration.html": ("integration.html", "text/html; charset=utf-8"),
}

REDIRECTS = {
    "/demo": "/embed-demo.html",
    "/demo/": "/embed-demo.html",
    "/integration": "/integration.html",
    "/integration/": "/integration.html",
}

_cache = {"key": None, "body": None, "etag": None}


def widget_bytes():
    """带 ETag 的组件源码；文件变了自动失效。"""
    st = os.stat(WIDGET)
    key = (st.st_mtime_ns, st.st_size)
    if _cache["key"] != key:
        with open(WIDGET, "rb") as f:
            body = f.read()
        _cache.update(key=key, body=body,
                      etag='"%s"' % hashlib.sha256(body).hexdigest()[:20])
    return _cache["body"], _cache["etag"]


class Handler(BaseHTTPRequestHandler):
    server_version = "reBOTCHA-CDN/1.0"

    def log_message(self, fmt, *args):
        sys.stderr.write("[reBOTCHA] %s %s\n" % (self.address_string(), fmt % args))

    # ---- 公共头 ----
    def _common(self, cache="no-store"):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "content-type")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Cache-Control", cache)
        self.send_header("X-Content-Type-Options", "nosniff")

    def _send(self, status, body, ctype, cache="no-store", extra=None):
        if isinstance(body, str):
            body = body.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self._common(cache)
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _json(self, status, obj):
        import json
        self._send(status, json.dumps(obj, ensure_ascii=False, indent=2),
                   "application/json; charset=utf-8")

    # ---- 路由 ----
    def do_OPTIONS(self):
        self.send_response(204)
        self._common()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        parsed = urlparse(self.path)
        path = unquote(parsed.path)

        if path == "/healthz":
            return self._json(200, {"ok": True, "service": "reBOTCHA", "version": "2.0.0"})

        # 组件本体：这是唯一需要接入方引用的东西
        if path in ("/v1/api.js", "/rebotcha-widget.js"):
            body, etag = widget_bytes()
            if self.headers.get("If-None-Match") == etag:
                self.send_response(304)
                self._common("public, max-age=300")
                self.send_header("ETag", etag)
                self.end_headers()
                return
            return self._send(
                200, body, "application/javascript; charset=utf-8",
                cache="no-cache",
                extra={"ETag": etag},
            )

        # 组件文档
        if path == "/v1":
            return self._json(200, {
                "service": "reBOTCHA",
                "version": "2.0.0",
                "script": "/v1/api.js",
                "auto_render": '<script src="http://%s/v1/api.js"></script>\n<div data-rebotcha></div>'
                               % self.headers.get("Host", "127.0.0.1:3099"),
                "explicit_render": "/v1/api.js?render=explicit",
                "api": ["render", "getResponse", "reset", "remove", "ready"],
                "params": {"render": "explicit | auto（默认 auto）", "onload": "全局函数名"},
            })

        if path in REDIRECTS:
            self.send_response(302)
            self.send_header("Location", REDIRECTS[path])
            self.send_header("Content-Length", "0")
            self._common()
            self.end_headers()
            return

        if path in ROUTES:
            filename, ctype = ROUTES[path]
            full = os.path.join(BASE, filename)
            try:
                with open(full, "rb") as f:
                    body = f.read()
            except OSError:
                return self._json(404, {"ok": False, "error": "not-found"})
            return self._send(200, body, ctype, cache="no-cache")

        if path == "/favicon.ico":
            return self._send(204, b"", "image/x-icon")

        return self._json(404, {"ok": False, "error": "not-found",
                                "hint": "可用路径：/、/demo/、/integration/、/v1/api.js、/v1"})


def main():
    ap = argparse.ArgumentParser(description="reBOTCHA hosted widget service")
    ap.add_argument("--port", type=int, default=int(os.environ.get("PORT", "3099")))
    ap.add_argument("--host", default="0.0.0.0")
    args = ap.parse_args()

    if not os.path.exists(WIDGET):
        sys.exit("找不到 v1/api.js，请先在同目录生成组件")

    httpd = ThreadingHTTPServer((args.host, args.port), Handler)
    host = "127.0.0.1" if args.host in ("0.0.0.0", "") else args.host
    print("reBOTCHA hosted service")
    print("  widget   : http://%s:%d/v1/api.js" % (host, args.port))
    print("  demo     : http://%s:%d/embed-demo.html" % (host, args.port))
    print("  integrate: http://%s:%d/integration.html" % (host, args.port))
    print("  meta     : http://%s:%d/v1" % (host, args.port))
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nbye")


if __name__ == "__main__":
    main()
