#!/usr/bin/env python3
"""Bidirectional socket bridge for the OCI Hermes sandbox.

The container has no IP route. Two per-sandbox UNIX sockets are the only
channels in or out:

* ``tcp-to-unix``  (inside the container): listens on the LLM proxy / Tool
  Gateway address (127.0.0.1:3000) and forwards to the host egress socket.
* ``unix-to-tcp``  (inside the container): listens on the API socket the host
  connects to and forwards to the Hermes API server on container loopback.

The host side runs the mirror image: an HTTP relay that only forwards the
approved LLM Proxy and Tool Gateway path prefixes, and a TCP relay that
publishes the Hermes API to the application. No raw packet path exists
between the sandbox and the host or the internet.
"""
from __future__ import annotations

import os
import socket
import sys
import threading

BUFFER = 64 * 1024


def pump(source: socket.socket, sink: socket.socket) -> None:
    try:
        while True:
            chunk = source.recv(BUFFER)
            if not chunk:
                break
            sink.sendall(chunk)
    except OSError:
        pass
    finally:
        try:
            sink.shutdown(socket.SHUT_WR)
        except OSError:
            pass


def handle(client: socket.socket, target: str | tuple[str, int]) -> None:
    upstream: socket.socket | None = None
    try:
        if isinstance(target, tuple):
            upstream = socket.create_connection(target, timeout=15)
        else:
            upstream = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
            upstream.settimeout(15)
            upstream.connect(target)
            upstream.settimeout(None)
        client.settimeout(None)
        worker = threading.Thread(target=pump, args=(client, upstream), daemon=True)
        worker.start()
        pump(upstream, client)
    except OSError:
        pass
    finally:
        if upstream is not None:
            try:
                upstream.close()
            except OSError:
                pass
        try:
            client.close()
        except OSError:
            pass


def listen_tcp(host: str, port: int) -> socket.socket:
    server = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    server.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    server.bind((host, port))
    server.listen(128)
    return server


def listen_unix(path: str) -> socket.socket:
    try:
        os.unlink(path)
    except FileNotFoundError:
        pass
    server = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    server.bind(path)
    os.chmod(path, 0o600)
    server.listen(128)
    return server


def main() -> None:
    if len(sys.argv) < 5:
        raise SystemExit(
            "usage: socket-bridge.py tcp-to-unix <host> <port> <unix> | "
            "unix-to-tcp <unix> <host> <port>"
        )
    mode = sys.argv[1]
    if mode == "tcp-to-unix":
        server = listen_tcp(sys.argv[2], int(sys.argv[3]))
        target: str | tuple[str, int] = sys.argv[4]
    elif mode == "unix-to-tcp":
        server = listen_unix(sys.argv[2])
        target = (sys.argv[3], int(sys.argv[4]))
    else:
        raise SystemExit(f"unknown mode: {mode}")

    while True:
        client, _ = server.accept()
        threading.Thread(target=handle, args=(client, target), daemon=True).start()


if __name__ == "__main__":
    main()
