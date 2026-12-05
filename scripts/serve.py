# 本地预览服务器（代替 python3 -m http.server）：告诉浏览器不要缓存，改了代码刷新就是新的。
#   python3 scripts/serve.py [端口，默认 8000]
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

class NoCache(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
print(f'http://localhost:{port}', flush=True)
ThreadingHTTPServer(('', port), NoCache).serve_forever()
