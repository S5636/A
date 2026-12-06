# -*- coding: utf-8 -*-
"""START.bat이 호출하는 실행 스크립트 (코어박스와 같은 구조).

1) 깃허브에 올라온 최신 코드를 받아서 바뀐 파일만 덮어쓴다 (data/ 폴더는 절대 안 건드림)
2) requirements.txt가 바뀌었을 때만 pip install
3) 서버 시작 + 브라우저 열기 + 켜져 있는 동안 2분마다 새 버전 확인
   (새 버전이 있으면 종료코드 42로 꺼지고, START.bat이 다시 켜준다)
"""
import hashlib
import os
import subprocess
import sys
import threading
import time
import webbrowser

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
os.chdir(BASE_DIR)
_SETUP_MARKER = os.path.join(BASE_DIR, ".setup_done")
PORT = 5052

_UPDATE_OWNER = "S5636"
_UPDATE_REPO = "A"
_UPDATE_BRANCH = "coin-bot"
_UPDATE_SUBDIR = "coin_bot"
_UPDATE_FILES = [
    "app.py",
    "collector.py",
    "backtest.py",
    "launcher.py",
    "START.bat",
    "requirements.txt",
    "README.md",
    "templates/index.html",
    "static/css/style.css",
    "static/js/app.js",
    "static/js/chart.umd.js",
]


def _ssl_context():
    import ssl
    try:
        import certifi
        return ssl.create_default_context(cafile=certifi.where())
    except Exception:
        return ssl.create_default_context()


def open_browser_later():
    time.sleep(2)
    try:
        webbrowser.open(f"http://127.0.0.1:{PORT}/")
    except Exception:
        pass


def self_update(quiet=False):
    """바뀐 코드 파일만 덮어쓴다. 인터넷이 안 되면 지금 파일 그대로 진행."""
    import urllib.request

    ctx = _ssl_context()
    updated, failed = [], []
    for rel in _UPDATE_FILES:
        url = (f"https://raw.githubusercontent.com/{_UPDATE_OWNER}/{_UPDATE_REPO}/"
               f"{_UPDATE_BRANCH}/{_UPDATE_SUBDIR}/{rel}")
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=15, context=ctx) as resp:
                remote_data = resp.read()
        except Exception as e:
            failed.append((rel, f"{type(e).__name__}: {e}"))
            continue
        local_path = os.path.join(BASE_DIR, rel)
        try:
            with open(local_path, "rb") as f:
                local_data = f.read()
        except Exception:
            local_data = None
        if remote_data != local_data:
            try:
                os.makedirs(os.path.dirname(local_path), exist_ok=True)
                tmp = local_path + ".new"
                with open(tmp, "wb") as f:
                    f.write(remote_data)
                os.replace(tmp, local_path)
                updated.append(rel)
            except Exception:
                pass
    if failed:
        print(f"[자동 업데이트] 깃허브에서 파일을 못 받아옴 ({len(failed)}/{len(_UPDATE_FILES)}개 실패) "
              f"- 인터넷/방화벽 문제일 수 있음:")
        for rel, err in failed[:3]:
            print(f"  - {rel}: {err}")
    if updated and not quiet:
        print(f"최신 버전으로 자동 업데이트됨: {', '.join(updated)}")
        print()
    return updated


def _update_watcher():
    """켜져 있는 동안 2분마다 새 코드 확인. 분석 도중이면 끝날 때까지 재시작을 미룬다
    (수집은 중간에 꺼져도 다음에 이어서 받으므로 미루지 않음)."""
    pending = False
    while True:
        time.sleep(120)
        if not pending:
            try:
                pending = bool(self_update(quiet=True))
            except Exception:
                pending = False
        if pending:
            try:
                import app
                busy = app.is_busy()
            except Exception:
                busy = False
            if busy:
                print("[자동 업데이트] 새 코드 받음 - 분석이 끝나면 재시작합니다.")
                continue
            print()
            print("[자동 업데이트] 새 코드 발견 - 서버 재시작합니다.")
            os._exit(42)
        else:
            print(f"[자동 업데이트] 확인함 - 변경 없음 ({time.strftime('%H:%M:%S')})")


def _requirements_hash():
    try:
        with open(os.path.join(BASE_DIR, "requirements.txt"), "rb") as f:
            return hashlib.sha256(f.read()).hexdigest()
    except Exception:
        return ""


def main():
    print("============================================")
    print("  COIN BOT - 코인 가격 패턴 검증 (매매 기능 없음)")
    print("============================================")
    print()

    print("최신 버전 확인 중...")
    self_update()

    current_hash = _requirements_hash()
    try:
        with open(_SETUP_MARKER, "r", encoding="utf-8") as f:
            already_done = f.read().strip() == current_hash and bool(current_hash)
    except Exception:
        already_done = False

    if already_done:
        print("필요한 프로그램이 이미 설치되어 있어서 설치 단계를 건너뜁니다.")
    else:
        print("필요한 프로그램을 확인/설치하는 중입니다... (처음 한 번만 시간이 걸려요)")
        result = subprocess.run([sys.executable, "-m", "pip", "install",
                                 "--disable-pip-version-check", "-r", "requirements.txt"])
        if result.returncode != 0:
            print()
            print("[오류] 설치 중 문제가 발생했습니다. 위 내용을 캡처해서 보내주세요.")
            return False
        try:
            with open(_SETUP_MARKER, "w", encoding="utf-8") as f:
                f.write(current_hash)
        except Exception:
            pass

    print()
    print("설치 완료. 서버를 시작합니다.")
    print(f"브라우저 주소:   http://127.0.0.1:{PORT}")
    print()
    print("켜지면 업비트 시세를 자동으로 받습니다.")
    print("  - 처음: 과거 3년치라 시간이 걸립니다 (진행 상황은 화면에 표시)")
    print("  - 다음부터: 새로 생긴 분량만 받아서 금방 끝납니다")
    print("이 창을 닫으면 프로그램이 종료됩니다. (받던 시세는 다음에 이어서 받음)")
    print("============================================")
    print()

    if os.environ.get("CBT_WAS_RUNNING") != "1":
        threading.Thread(target=open_browser_later, daemon=True).start()
    threading.Thread(target=_update_watcher, daemon=True).start()

    import app  # requirements 설치가 끝난 뒤에 import
    app.startup()
    app.app.run(host="127.0.0.1", port=PORT, debug=False)
    return True


if __name__ == "__main__":
    ok = True
    try:
        ok = main()
    except Exception:
        ok = False
        print()
        print("============================================")
        print("[오류] 실행 중 문제가 발생했습니다:")
        print("============================================")
        import traceback
        traceback.print_exc()

    print()
    print("============================================")
    if ok:
        print("서버가 종료되었습니다.")
    else:
        print("서버 실행에 실패했습니다. 위 내용을 캡처해서 보내주세요.")
    print("============================================")
    input("아무 키나 누르면 창이 닫힙니다...")
