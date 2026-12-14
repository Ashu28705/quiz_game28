(() => {
  const socket = io();
  const $ = (selector) => document.querySelector(selector);
  const state = { code: "", hostKey: "", quiz: null, timer: null };
  const createView = $("#create-view");
  const dashboard = $("#dashboard-view");
  const toast = $("#toast");
  let toastTimer;

  function showToast(message, type = "error") {
    toast.textContent = message;
    toast.className = `toast visible ${type}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.className = "toast"; }, 3600);
  }

  function setConnected(connected) {
    $("#host-status").innerHTML = `<i></i> ${connected ? "HOST CONSOLE" : "RECONNECTING…"}`;
    $("#host-status").classList.toggle("offline", !connected);
    $("#create-quiz").disabled = !connected;
  }

  function escapeText(text) {
    return String(text);
  }

  function renderPlayers(players) {
    $("#host-player-count").textContent = players.length;
    const list = $("#host-player-list");
    list.replaceChildren();
    if (!players.length) {
      list.innerHTML = '<div class="empty-state"><span>✦</span><b>Your lineup is waiting.</b><small>Share the room code to bring players in.</small></div>';
      return;
    }
    players.forEach((player, index) => {
      const row = document.createElement("div");
      row.className = "player-row";
      const avatar = document.createElement("span");
      avatar.className = `avatar avatar-tone-${index % 4}`;
      avatar.textContent = player.nickname.slice(0, 1).toUpperCase();
      const info = document.createElement("span");
      info.className = "player-info";
      const name = document.createElement("b");
      name.textContent = escapeText(player.nickname);
      const status = document.createElement("small");
      status.textContent = player.online ? "IN THE ROOM" : "DISCONNECTED";
      info.append(name, status);
      const dot = document.createElement("i");
      dot.className = player.online ? "online-dot" : "offline-dot";
      row.append(avatar, info, dot);
      list.append(row);
    });
  }

  function renderLeaderboard(players, targetId = "host-leaderboard", limit = 5) {
    const list = $(`#${targetId}`);
    list.replaceChildren();
    if (!players.length) {
      list.innerHTML = '<div class="empty-state compact-empty"><span>↗</span><small>Scores appear after round one.</small></div>';
      return;
    }
    players.slice(0, limit).forEach((player) => {
      const row = document.createElement("div");
      row.className = `leader-row ${player.rank <= 3 ? `leader-top-${player.rank}` : ""}`;
      const rank = document.createElement("span");
      rank.className = "leader-rank";
      rank.textContent = String(player.rank).padStart(2, "0");
      const name = document.createElement("b");
      name.className = "leader-name";
      name.textContent = escapeText(player.nickname);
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

  function renderQuestions(questions) {
    const list = $("#question-list");
    list.replaceChildren();
    $("#question-count").textContent = questions.length;
    if (!questions.length) {
      list.innerHTML = '<div class="empty-state"><span>✦</span><b>Your first question starts here.</b><small>Add at least one question to launch your game.</small></div>';
    }
    questions.forEach((question, index) => {
      const item = document.createElement("div");
      item.className = "question-row";
      const number = document.createElement("span");
      number.className = "question-row-number";
      number.textContent = String(index + 1).padStart(2, "0");
      const body = document.createElement("div");
      body.className = "question-row-body";
      const title = document.createElement("b");
      title.textContent = escapeText(question.text);
      const answer = document.createElement("small");
      answer.textContent = `Correct: ${question.options[question.correct_index]}`;
      body.append(title, answer);
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "remove-question";
      remove.setAttribute("aria-label", `Remove question ${index + 1}`);
      remove.textContent = "×";
      remove.dataset.index = index;
      item.append(number, body, remove);
      list.append(item);
    });
    const canEdit = state.quiz && state.quiz.status === "lobby";
    $("#question-form").hidden = !canEdit;
    $("#start-quiz").disabled = !questions.length || !canEdit;
    $("#host-control-hint").textContent = questions.length
      ? "Players can join while you’re in the lobby."
      : "Add at least one question to begin.";
  }

  function renderState(quiz) {
    state.quiz = quiz;
    $("#host-room-code").textContent = quiz.code;
    $("#share-url").textContent = `${location.host}/play`;
    renderPlayers(quiz.players);
    renderLeaderboard(quiz.leaderboard);
    renderQuestions(quiz.questions);
    const setup = quiz.status === "lobby";
    if (setup) $("#host-status").innerHTML = "<i></i> HOST CONSOLE";
    $("#question-manager").hidden = !setup;
    $("#live-question-card").hidden = setup || quiz.status === "finished" || quiz.phase === "results";
    $("#host-results-card").hidden = quiz.phase !== "results";
    $("#host-finished-card").hidden = quiz.status !== "finished";

    if (quiz.status === "finished") {
      $("#host-results-card").hidden = true;
      $("#live-question-card").hidden = true;
      renderLeaderboard(quiz.leaderboard, "final-host-leaderboard", 100);
      $("#host-status").innerHTML = "<i></i> GAME COMPLETE";
      return;
    }
    if (quiz.phase === "results") {
      const question = quiz.question;
      $("#correct-answer-label").textContent = question
        ? question.options[quiz.correct_index] || "Answer revealed"
        : "Answer revealed";
      $("#results-question-text").textContent = question ? question.text : "";
      const nextExists = quiz.question_index + 1 < quiz.questions.length;
      $("#next-question").innerHTML = nextExists
        ? 'Next question <span aria-hidden="true">→</span>'
        : 'Show final leaderboard <span aria-hidden="true">→</span>';
      $("#next-question-hint").textContent = nextExists ? "Start the next round when you’re ready." : "One last click to reveal the final standings.";
      $("#host-status").innerHTML = "<i></i> ROUND COMPLETE";
      return;
    }
    if (quiz.status === "live") {
      const question = quiz.question || quiz.questions[quiz.question_index + 1];
      const ready = quiz.phase === "ready";
      $("#host-question-heading").textContent = ready
        ? `Question ${quiz.question_index + 2} · Ready`
        : `Question ${question ? question.number : quiz.question_index + 1}`;
      $("#host-question-text").textContent = question ? question.text : "Ready when you are.";
      $("#host-countdown").hidden = ready;
      $("#end-question").textContent = ready ? "Start question →" : "End question & reveal →";
      $("#host-status").innerHTML = ready ? "<i></i> READY TO START" : "<i></i> QUESTION LIVE";
      if (!ready && quiz.deadline) startTimer(quiz.deadline);
    }
  }

  function startTimer(deadline) {
    clearInterval(state.timer);
    const update = () => {
      const seconds = Math.max(0, Math.ceil(deadline - Date.now() / 1000));
      $("#host-countdown").querySelector("span").textContent = String(seconds).padStart(2, "0");
      if (seconds <= 0) clearInterval(state.timer);
    };
    update();
    state.timer = setInterval(update, 100);
  }

  function sendHostEvent(event, extra = {}) {
    socket.emit(event, { code: state.code, host_key: state.hostKey, ...extra });
  }

  function createQuiz() {
    const newQuizButton = $("#create-another-quiz");
    if (newQuizButton) {
      newQuizButton.disabled = true;
      newQuizButton.textContent = "Creating a new room…";
    }
    socket.emit("create_quiz", { code: state.code, host_key: state.hostKey });
  }

  socket.on("connect", () => {
    setConnected(true);
    const savedCode = localStorage.getItem("quizverse_host_code");
    const savedKey = localStorage.getItem("quizverse_host_key");
    if (savedCode && savedKey) {
      state.code = savedCode;
      state.hostKey = savedKey;
      sendHostEvent("host_reconnect");
    }
  });
  socket.on("disconnect", () => setConnected(false));
  socket.on("connect_error", () => setConnected(false));
  socket.on("quiz_created", (data) => {
    clearInterval(state.timer);
    state.code = data.code;
    state.hostKey = data.host_key;
    localStorage.setItem("quizverse_host_code", state.code);
    localStorage.setItem("quizverse_host_key", state.hostKey);
    $("#question-form").reset();
    $("#create-quiz").disabled = false;
    $("#create-button-text").textContent = "Create a quiz room";
    $("#create-another-quiz").disabled = false;
    $("#create-another-quiz").innerHTML = 'Create another quiz <i data-lucide="arrow-right" class="icon-inline" aria-hidden="true"></i>';
    if (window.lucide) window.lucide.createIcons();
    createView.hidden = true;
    dashboard.hidden = false;
    renderState(data.state);
    showToast("Your arena is ready. Share the room code!", "success");
  });
  socket.on("host_state", (quiz) => {
    state.code = quiz.code;
    createView.hidden = true;
    dashboard.hidden = false;
    renderState(quiz);
  });
  socket.on("players_update", (data) => {
    renderPlayers(data.players);
  });
  socket.on("leaderboard_update", (data) => renderLeaderboard(data.leaderboard));
  socket.on("question_ended", (data) => {
    clearInterval(state.timer);
    if (state.quiz) {
      state.quiz.phase = "results";
      state.quiz.correct_index = data.correct_index;
      state.quiz.leaderboard = data.leaderboard;
      renderState(state.quiz);
    }
  });
  socket.on("quiz_finished", (data) => {
    if (state.quiz) {
      state.quiz.status = "finished";
      state.quiz.phase = "finished";
      if (Array.isArray(data.leaderboard)) state.quiz.leaderboard = data.leaderboard;
      renderState(state.quiz);
    }
  });
  socket.on("ready_for_next", () => showToast("Next round is ready when you are.", "success"));
  socket.on("action_error", (data) => showToast(data.message));

  $("#create-quiz").addEventListener("click", () => {
    $("#create-quiz").disabled = true;
    $("#create-button-text").textContent = "Creating your room…";
    createQuiz();
  });
  $("#create-another-quiz").addEventListener("click", createQuiz);
  $("#question-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const options = [...document.querySelectorAll('input[name="option"]')].map((input) => input.value.trim());
    const selected = document.querySelector('input[name="correct"]:checked');
    if (!selected) {
      showToast("Choose which answer is correct.");
      return;
    }
    sendHostEvent("add_question", {
      text: $("#question-text-input").value.trim(),
      options,
      correct_index: Number(selected.value),
    });
    $("#question-form").reset();
  });
  $("#question-list").addEventListener("click", (event) => {
    const remove = event.target.closest(".remove-question");
    if (remove) sendHostEvent("remove_question", { index: Number(remove.dataset.index) });
  });
  $("#start-quiz").addEventListener("click", () => sendHostEvent("start_quiz"));
  $("#end-question").addEventListener("click", () => {
    if (state.quiz && state.quiz.phase === "ready") sendHostEvent("host_start_question");
    else sendHostEvent("host_end_question");
  });
  $("#next-question").addEventListener("click", () => sendHostEvent("host_next_question"));
  $("#copy-code").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(state.code);
      showToast("Room code copied to clipboard.", "success");
    } catch (error) {
      showToast("Copy wasn’t available. Select and copy the room code.");
    }
  });
})();
