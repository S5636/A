# -*- coding: utf-8 -*-
"""COIN BOT - 업비트 과거 시세 패턴 검증 (조회 전용, 매매 기능 없음)."""
import time

from flask import Flask, jsonify, render_template, request

import backtest
import collector

app = Flask(__name__)
app.json.ensure_ascii = False


def _auto_analyze():
    """수집이 끝나면 일봉 -> 60분봉 -> 1분봉 순서로 자동 분석."""
    for tf in ("day", "min60", "min1"):
        if tf not in collector.data_summary():
            continue
        while backtest.STATE["running"]:
            time.sleep(2)
        backtest.run_analysis(tf)
        while backtest.STATE["running"]:
            time.sleep(2)


def start_collection():
    import threading
    return collector.run_collection(on_done=lambda: threading.Thread(target=_auto_analyze, daemon=True).start())


def is_busy():
    """자동 업데이트 재시작을 미뤄야 하는지 (분석 중일 때만).
    수집은 중간에 꺼져도 다음에 이어서 받으므로 미루지 않는다."""
    return bool(backtest.STATE["running"])


@app.route("/")
def index():
    return render_template("index.html")


@app.route("/api/status")
def status():
    c = dict(collector.STATE)
    if c.get("running") and c.get("started_at") and c.get("done"):
        elapsed = time.time() - c["started_at"]
        c["eta_min"] = round(elapsed / c["done"] * (c["total"] - c["done"]) / 60, 1)
    return jsonify({
        "collect": c,
        "analyze": dict(backtest.STATE),
        "data": collector.data_summary(),
        "timeframes": {k: v["label"] for k, v in collector.TIMEFRAMES.items()},
        "results": {tf: bool(backtest.load_results(tf)) for tf in collector.TIMEFRAMES},
    })


@app.route("/api/collect", methods=["POST"])
def collect():
    return jsonify({"started": start_collection()})


@app.route("/api/analyze", methods=["POST"])
def analyze():
    tf = (request.get_json(silent=True) or {}).get("tf", "day")
    if tf not in collector.TIMEFRAMES:
        return jsonify({"started": False, "error": "알 수 없는 단위"}), 400
    return jsonify({"started": backtest.run_analysis(tf)})


@app.route("/api/results")
def results():
    tf = request.args.get("tf", "day")
    return jsonify(backtest.load_results(tf) or {})


@app.route("/api/detail")
def detail():
    tf = request.args.get("tf", "day")
    pid = request.args.get("id", "")
    try:
        d = backtest.detail(tf, pid)
    except Exception as e:
        return jsonify({"error": f"{type(e).__name__}: {e}"}), 500
    if d is None:
        return jsonify({"error": "패턴을 찾지 못했습니다"}), 404
    return jsonify(d)


@app.route("/api/settings", methods=["GET", "POST"])
def settings():
    s = collector.load_settings()
    if request.method == "POST":
        body = request.get_json(silent=True) or {}
        if "minute_markets" in body:
            allowed = set(s.get("hour_markets") or [])
            s["minute_markets"] = [m for m in body["minute_markets"] if m in allowed][:20]
        for key in ("slippage_pct", "fee_pct"):
            if key in body:
                try:
                    v = float(body[key])
                    if 0 <= v <= 5:
                        s[key] = v
                except (TypeError, ValueError):
                    pass
        collector.save_settings(s)
        backtest._cache.clear()
    return jsonify(s)


def startup():
    """프로그램이 켜지면 바로 새로 생긴 분량 수집 -> 끝나면 자동 분석."""
    start_collection()
