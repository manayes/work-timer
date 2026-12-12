"""PC에서 앱을 열어 보기 위한 간단한 서버.

    python serve.py          -> 이 PC에서만:  http://localhost:8765
    python serve.py --lan    -> 같은 와이파이의 휴대폰에서도 접속 가능

Windows의 기본 서버는 .js 파일 형식을 잘못 알려 주는 경우가 있어 직접 지정한다.
"""
import http.server
import os
import sys

PORT = 8765


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".html": "text/html; charset=utf-8",
        ".js": "text/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".json": "application/json",
        ".webmanifest": "application/manifest+json",
        ".png": "image/png",
    }

    def do_GET(self):
        # 항상 파일을 새로 보내 브라우저에 옛 응답이 남지 않게 한다.
        del self.headers["If-Modified-Since"]
        super().do_GET()

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()


if __name__ == "__main__":
    os.chdir(os.path.dirname(os.path.abspath(__file__)))
    host = "0.0.0.0" if "--lan" in sys.argv else "127.0.0.1"
    with http.server.ThreadingHTTPServer((host, PORT), Handler) as httpd:
        print(f"http://localhost:{PORT} 에서 실행 중 (Ctrl+C 로 종료)")
        httpd.serve_forever()
