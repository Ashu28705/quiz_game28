import os
import random
import secrets
import string
import time
from threading import Lock

from flask import Flask, render_template
from flask_socketio import SocketIO, emit, join_room, leave_room


app = Flask(__name__)
app.config["SECRET_KEY"] = os.environ.get("SECRET_KEY", secrets.token_hex(24))
socketio = SocketIO(app, async_mode="threading")

QUIZ_DURATION_SECONDS = 10
quizzes = {}
quizzes_lock = Lock()


@app.get("/")
def home():
    return render_template("index.html")


@app.get("/play")
def player_page():
    return render_template("player.html")


@app.get("/host")
def host_page():
    return render_template("host.html")


def _new_code():
    alphabet = string.ascii_uppercase + string.digits
    while True:
        code = "".join(random.SystemRandom().choice(alphabet) for _ in range(6))
        if code not in quizzes:
            return code


def _player_list(quiz):
    return [
        {
            "player_id": player_id,
            "nickname": player["nickname"],
            "score": player["score"],
            "last_points": player["last_points"],
            "online": player["online"],
        }
        for player_id, player in quiz["players"].items()
    ]


def _leaderboard(quiz):
    ranked = sorted(
        _player_list(quiz),
        key=lambda player: (-player["score"], -player["last_points"], player["nickname"].lower()),
    )
    for rank, player in enumerate(ranked, start=1):
        player["rank"] = rank
    return ranked


def _question_at(quiz, index):
    if index < 0 or index >= len(quiz["questions"]):
        return None
    question = quiz["questions"][index]
    return {
        "number": index + 1,
        "total": len(quiz["questions"]),
        "text": question["text"],
        "options": question["options"],
    }


def _public_question(quiz):
    return _question_at(quiz, quiz["question_index"])


def _host_snapshot(quiz):
    question = (
        _question_at(quiz, quiz["question_index"] + 1)
        if quiz["status"] == "live" and quiz["phase"] == "ready"
        else _public_question(quiz)
    )
    snapshot = {
        "code": quiz["code"],
        "status": quiz["status"],
        "phase": quiz["phase"],
        "questions": quiz["questions"],
        "question": question,
        "question_index": quiz["question_index"],
        "players": _player_list(quiz),
        "leaderboard": _leaderboard(quiz),
        "deadline": quiz["deadline"],
        "duration": QUIZ_DURATION_SECONDS,
    }
    if quiz["phase"] == "results":
        snapshot["correct_index"] = quiz["questions"][quiz["question_index"]]["correct_index"]
    return snapshot


def _player_snapshot(quiz, player_id):
    player = quiz["players"][player_id]
    snapshot = {
        "code": quiz["code"],
        "nickname": player["nickname"],
        "score": player["score"],
        "phase": quiz["phase"],
        "status": quiz["status"],
        "question": _public_question(quiz),
        "deadline": quiz["deadline"],
        "duration": QUIZ_DURATION_SECONDS,
        "answered": player_id in quiz["answers"],
        "players": _player_list(quiz),
        "leaderboard": [] if quiz["phase"] == "finished" else _leaderboard(quiz),
        "last_result": player["last_result"],
    }
    if player_id in quiz["answers"]:
        snapshot["selected_index"] = quiz["answers"][player_id]["selected_index"]
    if quiz["phase"] == "results" and quiz["question_index"] >= 0:
        snapshot["correct_index"] = quiz["questions"][quiz["question_index"]]["correct_index"]
    return snapshot


def _emit_host_state(quiz):
    if quiz["host_sid"]:
        socketio.emit("host_state", _host_snapshot(quiz), to=quiz["host_sid"])


def _broadcast_players(quiz):
    socketio.emit(
        "players_update",
        {"players": _player_list(quiz), "count": len(quiz["players"])},
        to=quiz["code"],
    )


def _start_question(quiz):
    quiz["question_index"] += 1
    quiz["phase"] = "question"
    quiz["answers"] = {}
    quiz["deadline"] = time.time() + QUIZ_DURATION_SECONDS
    quiz["question_token"] += 1
    for player in quiz["players"].values():
        player["last_points"] = 0
        player["last_result"] = None
    question = _public_question(quiz)
    payload = {
        **question,
        "started_at": quiz["deadline"] - QUIZ_DURATION_SECONDS,
        "deadline": quiz["deadline"],
        "duration": QUIZ_DURATION_SECONDS,
    }
    socketio.emit("question_started", payload, to=quiz["code"])
    _emit_host_state(quiz)
    token = quiz["question_token"]
    code = quiz["code"]
    socketio.start_background_task(_question_clock, code, token)


def _question_clock(code, token):
    socketio.sleep(QUIZ_DURATION_SECONDS)
    with quizzes_lock:
        quiz = quizzes.get(code)
        if not quiz or quiz["phase"] != "question" or quiz["question_token"] != token:
            return
        _finish_question(quiz)


def _finish_question(quiz):
    quiz["phase"] = "results"
    correct_index = quiz["questions"][quiz["question_index"]]["correct_index"]
    for player_id, player in quiz["players"].items():
        answer = quiz["answers"].get(player_id)
        is_correct = answer is not None and answer["selected_index"] == correct_index
        player["last_result"] = {
            "selected_index": answer["selected_index"] if answer else None,
            "correct_index": correct_index,
            "correct": is_correct,
            "points": answer["points"] if is_correct else 0,
            "total_score": player["score"],
        }
        if player["sid"]:
            socketio.emit("your_result", player["last_result"], to=player["sid"])
    payload = {
        "correct_index": correct_index,
        "leaderboard": _leaderboard(quiz),
    }
    socketio.emit("question_ended", payload, to=quiz["code"])
    _emit_host_state(quiz)


def _authorized_host(data):
    code = str(data.get("code", "")).upper()
    quiz = quizzes.get(code)
    if quiz and secrets.compare_digest(str(data.get("host_key", "")), quiz["host_key"]):
        return quiz
    return None


@socketio.on("create_quiz")
def create_quiz(data):
    with quizzes_lock:
        previous_quiz = _authorized_host(data)
        sid = request_sid()
        if previous_quiz and previous_quiz["host_sid"] == sid:
            leave_room(previous_quiz["code"])
            previous_quiz["host_sid"] = None

        code = _new_code()
        host_key = secrets.token_urlsafe(24)
        quiz = {
            "code": code,
            "host_key": host_key,
            "host_sid": sid,
            "questions": [],
            "players": {},
            "answers": {},
            "question_index": -1,
            "question_token": 0,
            "status": "lobby",
            "phase": "lobby",
            "deadline": None,
        }
        quizzes[code] = quiz
        join_room(code)
        emit("quiz_created", {"code": code, "host_key": host_key, "state": _host_snapshot(quiz)})


def request_sid():
    from flask import request

    return request.sid


@socketio.on("host_reconnect")
def host_reconnect(data):
    with quizzes_lock:
        quiz = _authorized_host(data)
        if not quiz:
            emit("action_error", {"message": "That host session could not be restored."})
            return
        quiz["host_sid"] = request_sid()
        join_room(quiz["code"])
        emit("host_state", _host_snapshot(quiz))


@socketio.on("add_question")
def add_question(data):
    with quizzes_lock:
        quiz = _authorized_host(data)
        if not quiz or quiz["status"] != "lobby":
            emit("action_error", {"message": "Questions can only be edited before the quiz starts."})
            return
        text = str(data.get("text", "")).strip()
        options = data.get("options")
        try:
            correct_index = int(data.get("correct_index"))
        except (TypeError, ValueError):
            correct_index = -1
        if (
            not text
            or not isinstance(options, list)
            or len(options) != 4
            or any(not isinstance(option, str) or not option.strip() for option in options)
            or correct_index not in range(4)
        ):
            emit("action_error", {"message": "Add a question and four answer choices, then mark the correct one."})
            return
        quiz["questions"].append(
            {"text": text[:240], "options": [option.strip()[:120] for option in options], "correct_index": correct_index}
        )
        _emit_host_state(quiz)
        emit("question_added", {"count": len(quiz["questions"])})


@socketio.on("remove_question")
def remove_question(data):
    with quizzes_lock:
        quiz = _authorized_host(data)
        try:
            index = int(data.get("index"))
        except (TypeError, ValueError):
            index = -1
        if not quiz or quiz["status"] != "lobby" or index not in range(len(quiz["questions"])):
            emit("action_error", {"message": "That question cannot be removed."})
            return
        quiz["questions"].pop(index)
        _emit_host_state(quiz)


@socketio.on("start_quiz")
def start_quiz(data):
    with quizzes_lock:
        quiz = _authorized_host(data)
        if not quiz or quiz["status"] != "lobby" or not quiz["questions"]:
            emit("action_error", {"message": "Add at least one question before starting the quiz."})
            return
        quiz["status"] = "live"
        quiz["phase"] = "ready"
        socketio.emit("quiz_started", {"message": "The quiz is live. Get ready!"}, to=quiz["code"])
        _emit_host_state(quiz)


@socketio.on("host_start_question")
def host_start_question(data):
    with quizzes_lock:
        quiz = _authorized_host(data)
        if not quiz or quiz["status"] != "live" or quiz["phase"] != "ready":
            emit("action_error", {"message": "The quiz is not ready for a question."})
            return
        _start_question(quiz)


@socketio.on("host_end_question")
def host_end_question(data):
    with quizzes_lock:
        quiz = _authorized_host(data)
        if not quiz or quiz["phase"] != "question":
            emit("action_error", {"message": "There is no active question to end."})
            return
        _finish_question(quiz)


@socketio.on("host_next_question")
def host_next_question(data):
    with quizzes_lock:
        quiz = _authorized_host(data)
        if not quiz or quiz["status"] != "live" or quiz["phase"] != "results":
            emit("action_error", {"message": "Finish the current question before continuing."})
            return
        if quiz["question_index"] + 1 >= len(quiz["questions"]):
            quiz["status"] = "finished"
            quiz["phase"] = "finished"
            socketio.emit(
                "quiz_finished",
                {"finished": True},
                to=quiz["code"],
            )
            _emit_host_state(quiz)
            return
        quiz["phase"] = "ready"
        _emit_host_state(quiz)
        emit("ready_for_next", {"question_number": quiz["question_index"] + 2})


@socketio.on("join_quiz")
def join_quiz(data):
    code = str(data.get("code", "")).strip().upper()
    player_id = str(data.get("player_id", "")).strip()
    nickname = str(data.get("nickname", "")).strip()
    with quizzes_lock:
        quiz = quizzes.get(code)
        if not quiz:
            emit("join_error", {"message": "We couldn't find that room. Double-check the code."})
            return
        if not player_id or len(player_id) > 80 or not nickname:
            emit("join_error", {"message": "Enter a nickname to join the quiz."})
            return
        player = quiz["players"].get(player_id)
        if not player:
            if quiz["status"] != "lobby":
                emit("join_error", {"message": "This quiz has already started. New players can't join now."})
                return
            player = {
                "nickname": nickname[:24],
                "score": 0,
                "last_points": 0,
                "sid": request_sid(),
                "online": True,
                "last_result": None,
            }
            quiz["players"][player_id] = player
        else:
            player["nickname"] = nickname[:24]
            player["sid"] = request_sid()
            player["online"] = True
        join_room(code)
        emit("joined_quiz", {"player_id": player_id, **_player_snapshot(quiz, player_id)})
        _broadcast_players(quiz)
        socketio.emit("leaderboard_update", {"leaderboard": _leaderboard(quiz)}, to=code)
        _emit_host_state(quiz)


@socketio.on("player_answer")
def player_answer(data):
    code = str(data.get("code", "")).upper()
    player_id = str(data.get("player_id", ""))
    try:
        selected_index = int(data.get("selected_index"))
    except (TypeError, ValueError):
        selected_index = -1
    with quizzes_lock:
        quiz = quizzes.get(code)
        player = quiz["players"].get(player_id) if quiz else None
        if not quiz or not player or player["sid"] != request_sid():
            emit("answer_error", {"message": "Your player session is no longer active. Rejoin the room."})
            return
        if quiz["phase"] != "question":
            emit("answer_error", {"message": "This question is no longer accepting answers."})
            return
        if time.time() >= quiz["deadline"]:
            emit("answer_error", {"message": "Time's up. Your answer wasn't submitted."})
            return
        if player_id in quiz["answers"]:
            emit("answer_error", {"message": "Your answer is already locked in."})
            return
        if selected_index not in range(4):
            emit("answer_error", {"message": "Choose one of the four answers."})
            return
        correct_index = quiz["questions"][quiz["question_index"]]["correct_index"]
        remaining = max(0, quiz["deadline"] - time.time())
        points = 100 + int(100 * remaining / QUIZ_DURATION_SECONDS) if selected_index == correct_index else 0
        player["score"] += points
        player["last_points"] = points
        quiz["answers"][player_id] = {
            "selected_index": selected_index,
            "points": points,
            "correct": selected_index == correct_index,
        }
        emit("answer_received", {"selected_index": selected_index, "points_pending": points})
        _broadcast_players(quiz)


@socketio.on("disconnect")
def on_disconnect():
    sid = request_sid()
    with quizzes_lock:
        for quiz in quizzes.values():
            changed = False
            for player in quiz["players"].values():
                if player["sid"] == sid:
                    player["online"] = False
                    changed = True
            if changed:
                _broadcast_players(quiz)
                _emit_host_state(quiz)
            if quiz["host_sid"] == sid:
                quiz["host_sid"] = None


if __name__ == "__main__":
    socketio.run(
        app,
        host="0.0.0.0",
        port=int(os.environ.get("PORT", "5000")),
        debug=os.environ.get("FLASK_DEBUG") == "1",
        allow_unsafe_werkzeug=True,
    )
