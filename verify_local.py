"""Run optional checks on a personal development machine with synthetic records."""
import argparse
import os
import shutil
import subprocess
import tempfile
import threading
from pathlib import Path

import server


def android():
    sdk = Path(os.environ.get("ANDROID_HOME") or os.environ.get("ANDROID_SDK_ROOT") or
               Path.home() / "AppData" / "Local" / "Android" / "Sdk")
    adb = shutil.which("adb") or shutil.which("adb", path=str(sdk / "platform-tools"))
    gradle = shutil.which("gradlew", path=str(server.ROOT)) or shutil.which("gradle")
    if not adb or not gradle:
        raise SystemExit("Install Android SDK platform tools and Gradle 8.13, then set ANDROID_HOME and PATH.")
    if os.getenv("APP_ORIGIN"):
        raise SystemExit("Unset APP_ORIGIN for local Android testing.")
    subprocess.run([adb, "get-state"], check=True)
    args = [gradle, "-PappOrigin="+server.LOCAL_URL, "-PrevenueCatKey="]
    subprocess.run([*args, ":app:assembleDebug", ":app:assembleDebugAndroidTest"], check=True, cwd=server.ROOT)
    with server.ThreadingHTTPServer(("127.0.0.1", 0), server.Handler) as http:
        threading.Thread(target=http.serve_forever, daemon=True).start()
        try:
            subprocess.run([adb, "reverse", "--no-rebind", "tcp:8751", f"tcp:{http.server_port}"], check=True)
            try:
                subprocess.run([*args, ":app:connectedDebugAndroidTest"], check=True, cwd=server.ROOT)
            finally:
                subprocess.run([adb, "reverse", "--remove", "tcp:8751"], check=True)
        finally:
            http.shutdown()
    print("Android checks passed. APK: app/build/outputs/apk/debug/app-debug.apk")


def ai():
    if not os.getenv("LOCAL_MODEL"):
        raise SystemExit("Set LOCAL_MODEL to an installed Ollama model before running the AI check.")
    db = server.connect()
    try:
        with db:
            _, token = server.api(db, "register", dict(email="demo@example.test", business="Demo",
                                                        password="test-only-1234"), "")
            db.execute("UPDATE users SET plan='Pro',expires=?", (server.time.time()+300,))
        with db:
            server.api(db, "entry", dict(kind="sale", name="Example", amount="500", paid="500",
                                         requestId="demo"), token)
        result, _ = server.api(db, "assistant", {"question": "What were this month's sales in INR?"}, token)
        print("Live model reply (expected INR 500; verify manually):", result["answer"])
    finally:
        db.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("check", choices=["android", "ai"])
    check = parser.parse_args().check
    with tempfile.TemporaryDirectory() as tmp:
        server.DB = Path(tmp) / "demo.sqlite"
        server.init()
        if check == "android":
            android()
        else:
            ai()
