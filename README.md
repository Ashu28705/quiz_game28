<div align="center">

# ✦ QUIZVERSE

### Think fast. Rise higher.

**A live quiz arena for friends, classrooms, game nights, and friendly rivalries.**

[Play a game](http://localhost:5000/play) · [Host a quiz](http://localhost:5000/host)

</div>

---

## What is QUIZVERSE?

QUIZVERSE turns a set of questions into a live, head-to-head quiz. One person hosts and runs the rounds; everyone else joins with a room code and a nickname. Questions appear together, the clock counts down, and the leaderboard changes as points come in.

No player accounts or sign-up needed. Just bring your people and your best answers.

## Start playing

If QUIZVERSE is already running, open:

- **Host:** [localhost:5000/host](http://localhost:5000/host)
- **Join a game:** [localhost:5000/play](http://localhost:5000/play)

To start it on a Windows computer for the first time, open PowerShell in the project folder and run:

```powershell
py -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python app.py
```

Then visit [localhost:5000](http://localhost:5000).

## Hosting a quiz

1. Open the **Host** page and choose **Create a quiz room**.
2. Add a question, enter four possible answers, and select the correct one.
3. Add as many questions as you like. You can remove a question before the quiz begins.
4. Share the room code with your players. They should join before you start the quiz.
5. Select **Start the quiz**, then start each question when everyone is ready.
6. After a round, review the revealed answer and leaderboard. Choose **Next question** to continue.
7. After the final round, show the final leaderboard—or choose **Create another quiz** to get a new room code and start with a clean question list.

The host controls when each question begins and when the quiz moves on. Questions close automatically after ten seconds.

## Joining as a player

1. Open the **Join a game** page.
2. Enter a nickname and the room code from your host.
3. Wait in the lobby until the host starts the quiz.
4. Pick one of the four answers before the countdown reaches zero. Your first choice is locked in.
5. See whether you were right, how many points you earned, and where you stand on the leaderboard.
6. Stay in the game for the next round—or celebrate when the final standings appear.

You can refresh your player page and rejoin the same active room to recover your score and current round. Join before the quiz starts; new players cannot enter a quiz already in progress.

## Points & leaderboard

- **Correct answer:** 100 base points, plus a speed bonus of up to 100 points.
- **Incorrect answer:** 0 points.
- **No answer before time runs out:** 0 points.
- **One answer per question:** once you choose, your answer is locked.

Players can follow the live leaderboard between rounds, with the top three highlighted. When the host ends the quiz, the final leaderboard stays in the host console; players see their own final score instead.

## Playing together on one computer or network

Open the host page in one tab and the player page in another. Each player can join from a separate browser tab with their own nickname. To play from another device on the same Wi-Fi, open the player page using the host computer's local network address and enter the room code.

## Quick fixes

- **“We couldn't find that room”** — check the room code and ask the host to confirm the room is still open.
- **The quiz has already started** — ask the host to create a new room for players who haven't joined yet.
- **The room code changed** — use the latest code shown in the host console.
- **The host restarted the app** — create a new room and share its new code.

---

<div align="center">

**One room. Ten seconds. Your moment.**

</div>
