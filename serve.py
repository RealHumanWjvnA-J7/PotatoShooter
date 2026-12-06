#!/usr/bin/env python3
"""Local dev server for Potato Shooter.

Same as `python3 -m http.server`, but it tells the browser not to cache
anything. Without that, browsers keep reusing old copies of the JavaScript
modules for hours after you update the game (python's server sends no
caching headers, so the browser guesses), and you end up running a mix of
old and new files.
"""
import functools
import http.server
import os
import sys


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store, must-revalidate')
        self.send_header('Expires', '0')
        super().end_headers()

    def send_head(self):
        # Never answer 304 Not Modified - always send the current file.
        if 'If-Modified-Since' in self.headers:
            del self.headers['If-Modified-Since']
        return super().send_head()


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8642
    root = os.path.dirname(os.path.abspath(__file__))
    handler = functools.partial(NoCacheHandler, directory=root)
    with http.server.ThreadingHTTPServer(('', port), handler) as httpd:
        print(f'Serving Potato Shooter on http://localhost:{port} (no caching)')
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == '__main__':
    main()
