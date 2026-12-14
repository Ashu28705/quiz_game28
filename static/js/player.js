(() => {
  const socket = io();
  const $ = (selector) => document.querySelector(selector);
  const views = ["join-view", "lobby-view", "question-view", "results-view"];
  const savedId = sessionStorage.getItem("quizverse_player_id");
  const playerId = savedId || (crypto.randomUUID ? crypto.randomUUID() : `qv-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  sessionStorage.setItem("quizverse_player_id", playerId);
  const state = {
    code: localStorage.getItem("quizverse_player_code") || "",
    nickname: localStorage.getItem("quizverse_player_name") || "",
    playerId,
    currentQuestion: null,
    answered: false,
    selectedIndex: null,
    currentResult: null,
    timer: null,
    toastTimer: null,
  };

  function showView(id) {
    views.forEach((view) => { $(`#${view}`).hidden = view !== id; });
  }

  function showToast(message, type = "error") {
    const toast = $("#toast");
    toast.textContent = message;
    toast.className = `toast visible ${type}`;
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => { toast.className = "toast"; }, 3600);
  }

  function setRoom(code) {
    state.code = code;
    $("#room-pill").hidden = false;
    $("#room-code-nav").textContent = code;
    $("#lobby-room-code").textContent = code;
    $("#active-room-code").textContent = code;
  }

  function updatePlayers(players) {
    $("#player-count").textContent = players.length;
    const list = $("#player-list");
    list.replaceChildren();
    if (!players.length) {
      list.innerHTML = '<div class="empty-state"><span>✦</span><b>Waiting for the first player.</b><small>Share the room code and rally your crew.</small></div>';
      return;
    }
    players.forEach((player, index) => {
      const row = document.createElement("div");
      row.className = `player-row ${player.player_id === state.playerId ? "is-self" : ""}`;
      const avatar = document.createElement("span");
      avatar.className = `avatar avatar-tone-${index % 4}`;
      avatar.textContent = player.nickname.slice(0, 1).toUpperCase();
      const info = document.createElement("span");
      info.className = "player-info";
      const name = document.createElement("b");
      name.textContent = player.nickname;
      const label = document.createElement("small");
      label.textContent = player.player_id === state.playerId ? "THAT’S YOU" : (player.online ? "IN THE ROOM" : "DISCONNECTED");
      info.append(name, label);
      const dot = document.createElement("i");
      dot.className = player.online ? "online-dot" : "offline-dot";
      row.append(avatar, info, dot);
      list.append(row);
    });
  }

  function renderLeaderboard(players) {
    const list = $("#leaderboard");
    list.replaceChildren();
    if (!players || !players.length) {
      list.innerHTML = '<div class="empty-state compact-empty"><span>↗</span><small>Leaderboard updates after each round.</small></div>';
      return;
    }
    players.forEach((player) => {
      const row = document.createElement("div");
      row.className = `leader-row ${player.rank <= 3 ? `leader-top-${player.rank}` : ""} ${player.player_id === state.playerId ? "leader-self" : ""}`;
      const rank = document.createElement("span");
      rank.className = "leader-rank";
      rank.textContent = String(player.rank).padStart(2, "0");
      const name = document.createElement("b");
      name.className = "leader-name";
      name.textContent = player.nickname;
      const delta = document.createElement("small");
      delta.className = "leader-delta";
      delta.textContent = player.last_points ? `+${player.last_points}` : "";
      const score = document.createElement("strong");
      score.className = "leader-score";
      score.textContent = player.score.toLocaleString();
      row.append(rank, name, delta, score);
      list.append(row);
    });
  }

  function renderQuestion(question, deadline, answered = false, selectedIndex = null) {
    if (!question) return;
    clearInterval(state.timer);
    state.currentQuestion = question;
    state.answered = answered;
    state.selectedIndex = selectedIndex;
    state.currentResult = null;
    showView("question-view");
    $("#question-progress-text").textContent = `QUESTION ${String(question.number).padStart(2, "0")} OF ${String(question.total).padStart(2, "0")}`;
    $("#progress-bar").style.width = `${(question.number / question.total) * 100}%`;
    $("#question-kicker").textContent = `QUESTION ${String(question.number).padStart(2, "0")}`;
    $("#question-text").textContent = question.text;
    $("#current-score").textContent = (Number($("#current-score").textContent) || 0).toLocaleString();
    const options = $("#answer-options");
    options.replaceChildren();
    question.options.forEach((option, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "answer-option";
      button.disabled = answered;
      button.dataset.index = index;
      const letter = document.createElement("span");
      letter.className = "answer-letter";
      letter.textContent = String.fromCharCode(65 + index);
      const text = document.createElement("span");
      text.className = "answer-text";
      text.textContent = option;
      const mark = document.createElement("span");
      mark.className = "answer-mark";
      mark.textContent = answered && selectedIndex === index ? "✓" : "↗";
      button.append(letter, text, mark);
      if (answered) {
        button.classList.add("answer-locked");
        if (selectedIndex === index) button.classList.add("answer-selected");
      }
      options.append(button);
    });
    $("#answer-feedback").textContent = answered ? "Answer locked in. The results are coming…" : "";
    $("#timer-caption").textContent = answered ? "ANSWER LOCKED" : "CHOOSE QUICKLY";
    const updateTimer = () => {
      const seconds = Math.max(0, Math.ceil(deadline - Date.now() / 1000));
      $("#countdown-number").textContent = String(seconds).padStart(2, "0");
      $("#countdown-ring").style.setProperty("--timer-progress", `${Math.max(0, (deadline - Date.now() / 1000) / 10) * 360}deg`);
      $("#countdown-ring").classList.toggle("timer-warning", seconds <= 3);
      if (seconds <= 0) {
        clearInterval(state.timer);
        $("#timer-caption").textContent = "TIME’S UP";
        if (!state.answered) $("#answer-feedback").textContent = "Time’s up. Waiting for the reveal…";
        [...options.children].forEach((button) => { button.disabled = true; });
      }
    };
    updateTimer();
    state.timer = setInterval(updateTimer, 100);
  }

  function showResults(result, leaderboard, finished = false) {
    clearInterval(state.timer);
    showView("results-view");
    state.currentResult = result || state.currentResult;
    const outcome = state.currentResult;
    const correct = outcome && outcome.correct;
    $("#result-emblem").textContent = correct ? "✓" : "✦";
    $("#result-emblem").className = `result-emblem ${correct ? "result-correct" : "result-neutral"}`;
    $("#result-kicker").textContent = finished ? "QUIZ COMPLETE" : "ROUND COMPLETE";
    $("#result-title").textContent = finished ? "That’s a wrap." : (correct ? "Nailed it." : "Keep climbing.");
    $("#result-subtitle").textContent = finished
      ? "The host has closed the quiz. Here’s your final score."
      : (correct ? "Quick thinking pays off. Your points are in." : "The right answer is highlighted. There’s always another round.");
    const correctIndex = outcome && outcome.correct_index;
    const correctAnswer = state.currentQuestion && Number.isInteger(correctIndex)
      ? state.currentQuestion.options[correctIndex]
      : "";
    $("#revealed-answer").hidden = !correctAnswer;
    $("#revealed-answer-text").textContent = correctAnswer;
    $("#round-points").textContent = `+${outcome ? outcome.points : 0}`;
    $("#result-total").textContent = outcome ? outcome.total_score.toLocaleString() : (Number($("#current-score").textContent) || 0).toLocaleString();
    $("#current-score").textContent = outcome ? outcome.total_score : $("#current-score").textContent;
    renderLeaderboard(finished ? [] : (leaderboard || []));
    $("#player-leaderboard-card").hidden = finished;
    $("#next-round-note").hidden = finished;
    $("#finished-home").hidden = !finished;
  }

  function enterRoom(data) {
    setRoom(data.code);
    state.nickname = data.nickname;
    state.currentQuestion = data.question || null;
    localStorage.setItem("quizverse_player_code", data.code);
    localStorage.setItem("quizverse_player_name", data.nickname);
    $("#self-name").textContent = data.nickname;
    $("#self-avatar").textContent = data.nickname.slice(0, 1).toUpperCase();
    $("#current-score").textContent = data.score || 0;
    updatePlayers(data.players || []);
    if (data.status === "finished" || data.phase === "finished") {
      showResults(data.last_result, data.leaderboard, true);
    } else if (data.phase === "question" && data.question) {
      renderQuestion(data.question, data.deadline, data.answered, data.selected_index);
    } else if (data.phase === "results" && data.question) {
      showResults(data.last_result, data.leaderboard);
    } else {
      showView("lobby-view");
      renderLeaderboard(data.leaderboard || []);
    }
  }

  function joinSavedRoom() {
    if (state.code && state.nickname) {
      socket.emit("join_quiz", { code: state.code, nickname: state.nickname, player_id: state.playerId });
    }
  }

  $("#join-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const nickname = $("#nickname").value.trim();
    const code = $("#room-code").value.trim().toUpperCase();
    if (!nickname || !code) return;
    $("#join-button-text").textContent = "Finding your room…";
    socket.emit("join_quiz", { code, nickname, player_id: state.playerId });
  });
  $("#room-code").addEventListener("input", (event) => {
    event.target.value = event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
  });
  $("#answer-options").addEventListener("click", (event) => {
    const button = event.target.closest(".answer-option");
    if (!button || state.answered || !state.currentQuestion) return;
    state.answered = true;
    state.selectedIndex = Number(button.dataset.index);
    [...$("#answer-options").children].forEach((option) => {
      option.disabled = true;
      option.classList.add("answer-locked");
    });
    button.classList.add("answer-selected");
    button.querySelector(".answer-mark").textContent = "✓";
    $("#answer-feedback").textContent = "Locked in. Let’s see how you did…";
    $("#timer-caption").textContent = "ANSWER LOCKED";
    socket.emit("player_answer", {
      code: state.code,
      player_id: state.playerId,
      selected_index: state.selectedIndex,
    });
  });

  socket.on("connect", joinSavedRoom);
  socket.on("joined_quiz", (data) => {
    $("#join-button-text").textContent = "Enter the arena";
    enterRoom(data);
    showToast(`You’re in, ${data.nickname}. Good luck!`, "success");
  });
  socket.on("join_error", (data) => {
    $("#join-button-text").textContent = "Enter the arena";
    showView("join-view");
    showToast(data.message);
  });
  socket.on("action_error", (data) => showToast(data.message));
  socket.on("answer_error", (data) => {
    if (state.answered && data.message.includes("already locked")) return;
    showToast(data.message);
  });
  socket.on("players_update", (data) => updatePlayers(data.players));
  socket.on("quiz_started", (data) => {
    showView("lobby-view");
    showToast(data.message, "success");
  });
  socket.on("question_started", (question) => {
    state.currentResult = null;
    renderQuestion(question, question.deadline);
  });
  socket.on("answer_received", (data) => {
    state.answered = true;
    state.selectedIndex = data.selected_index;
  });
  socket.on("your_result", (result) => {
    state.currentResult = result;
  });
  socket.on("leaderboard_update", (data) => {
    if ($("#results-view").hidden === false) renderLeaderboard(data.leaderboard);
  });
  socket.on("question_ended", (data) => {
    const fallback = {
      correct: state.selectedIndex === data.correct_index,
      selected_index: state.selectedIndex,
      correct_index: data.correct_index,
      points: 0,
      total_score: Number($("#current-score").textContent) || 0,
    };
    showResults(state.currentResult || fallback, data.leaderboard);
  });
  socket.on("quiz_finished", (data) => {
    showResults(state.currentResult, data.leaderboard, true);
  });
  socket.on("connect_error", () => showToast("Connection interrupted. Reconnecting…"));

  if (state.nickname) $("#nickname").value = state.nickname;
  if (state.code) $("#room-code").value = state.code;
})();
