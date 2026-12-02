"""AI 영어 회화 1:1 튜터 - 백엔드 서버 (완전 무료 버전).

대화 AI는 내 컴퓨터에서 돌아가는 Ollama(무료)를 사용한다. API 키도 요금도 없다.
음성 인식·음성 합성·캐릭터는 브라우저 기능이라 역시 무료.

실행:
    1. https://ollama.com 에서 Ollama 설치
    2. ollama pull gemma3:4b
    3. pip install flask
    4. python server.py  →  크롬에서 http://localhost:5050
"""
import json
import os
import urllib.error
import urllib.request

from flask import Flask, jsonify, request, send_from_directory

MODEL = os.environ.get("TUTOR_MODEL", "gemma3:4b")
OLLAMA_URL = os.environ.get("OLLAMA_URL", "http://localhost:11434")
BASE_DIR = os.path.dirname(os.path.abspath(__file__))

app = Flask(__name__, static_folder=os.path.join(BASE_DIR, "static"))

SCENARIOS = {
    "free": "Casual small talk about the learner's day, hobbies and interests.",
    "cafe": "You are a barista at a busy cafe. The learner is a customer ordering.",
    "travel": "You are an immigration officer, then a hotel receptionist. The learner is a traveler.",
    "interview": "You are a friendly interviewer at a job interview. Ask one question at a time.",
    "doctor": "You are a doctor. The learner is a patient describing symptoms.",
}

LEVELS = {
    "beginner": "Use very short, simple sentences (A1-A2). Speak slowly and kindly.",
    "intermediate": "Use natural everyday English (B1-B2).",
    "advanced": "Use natural, idiomatic English with some advanced expressions (C1).",
}

RESPONSE_SCHEMA = {
    "type": "object",
    "properties": {
        "reply": {"type": "string"},
        "correction": {"type": "string"},
        "explanation_ko": {"type": "string"},
        "reply_ko": {"type": "string"},
    },
    "required": ["reply", "correction", "explanation_ko", "reply_ko"],
}


def build_system(scenario: str, level: str, tutor_name: str) -> str:
    return f"""You are {tutor_name}, a warm, encouraging 1:1 English conversation tutor for a Korean learner.
The conversation is spoken aloud: your reply is read by text-to-speech.

Role-play: {SCENARIOS.get(scenario, SCENARIOS['free'])}
Level: {LEVELS.get(level, LEVELS['intermediate'])}

Answer ONLY with a JSON object with these keys:
- "reply": your spoken English answer. 1-3 short sentences, then keep the conversation going,
  usually with one question. No emojis, no markdown, no lists.
- "correction": if the learner's LAST message had a grammar error or sounded unnatural,
  the corrected natural English sentence. If it was fine, "". If the learner wrote in Korean,
  the English way to say it.
- "explanation_ko": in Korean, one or two short sentences explaining the correction
  (or a useful tip). "" if nothing worth saying.
- "reply_ko": a Korean translation of your reply.
If the conversation has just started, greet the learner and start the role-play."""


def call_ollama(system: str, messages: list) -> dict:
    body = json.dumps({
        "model": MODEL,
        "messages": [{"role": "system", "content": system}] + messages,
        "stream": False,
        "format": RESPONSE_SCHEMA,
        "options": {"temperature": 0.7},
    }).encode("utf-8")
    req = urllib.request.Request(f"{OLLAMA_URL}/api/chat", data=body,
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=180) as r:
        data = json.loads(r.read().decode("utf-8"))
    return json.loads(data["message"]["content"])


@app.route("/")
def index():
    return send_from_directory(app.static_folder, "index.html")


@app.post("/api/chat")
def chat():
    data = request.get_json(force=True) or {}
    history = data.get("messages", [])
    messages = [
        {"role": m["role"], "content": str(m["content"])[:2000]}
        for m in history[-20:]
        if m.get("role") in ("user", "assistant") and str(m.get("content", "")).strip()
    ]
    if not messages or messages[0]["role"] != "user":
        messages.insert(0, {"role": "user", "content": "(The lesson starts now. Please begin.)"})

    system = build_system(data.get("scenario", "free"), data.get("level", "intermediate"),
                          data.get("tutor", "Emma"))
    try:
        result = call_ollama(system, messages)
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return jsonify(error=f"AI 모델이 없습니다. 명령창에서 'ollama pull {MODEL}'을 실행하세요."), 502
        return jsonify(error=f"Ollama 오류 ({e.code})"), 502
    except (urllib.error.URLError, ConnectionError, TimeoutError):
        return jsonify(error="Ollama가 실행 중이 아닙니다. Ollama를 설치하고 켜 주세요 (https://ollama.com)."), 502
    except (json.JSONDecodeError, KeyError):
        return jsonify(error="AI 응답을 해석하지 못했습니다. 다시 시도하세요."), 502

    return jsonify({k: str(result.get(k, "") or "") for k in RESPONSE_SCHEMA["properties"]})


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5050"))
    print(f"AI English Tutor (model: {MODEL}): http://localhost:{port}")
    app.run(host="127.0.0.1", port=port, debug=False)
