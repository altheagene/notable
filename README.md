# Notable

[![CI](https://github.com/altheagene/notable/actions/workflows/ci.yml/badge.svg)](https://github.com/altheagene/notable/actions/workflows/ci.yml)

**Study smarter, stay organized, and make every review count.**

Notable is a web-based flashcard app with AI built in. Type a topic or paste your own notes and Notable writes the cards for you. Or build stacks by hand. Then study with active recall while spaced review brings each card back just before you'd forget it.

Making study material takes less time, so you spend more of it learning. Whether you're preparing for an exam, picking up a new language or revisiting old topics, Notable turns information into short, manageable study sessions.

## Features

### Make cards
- **Generate from a topic.** Type "mitosis" or "Spanish verbs" and the AI writes a full stack. Cards stream in one by one as the AI writes them.
- **Generate from your notes.** Paste class notes or load a PDF, `.txt` or `.md` file. The AI uses only what's in your notes, and you check, edit or untick every draft before anything is saved.
- **Three kinds of card.** Question and answer, multiple choice (you write the wrong options, or the AI does) and true or false.
- **Build by hand.** The stack editor has drag-to-reorder cards, card images, tags, colours and cover images.
- **Import.** Bring cards in from Quizlet or Anki exports, or any CSV or TSV spreadsheet.
- **Share by link.** Turn on a private link for any stack. Anyone can view the cards; people with an account can save their own copy.
- **Explore.** Publish a stack (a title, 5 cards and a topic tag) and anyone can find it: search, topic chips, and Trending / Newest / Most saved. Trending counts saves from the last 7 days. A "Notable team" account seeds Explore with starter stacks so it's never empty, and stacks reported by 3 people come off Explore for good. Only usernames are shown.
- **Folders and search.** Group stacks into folders, drag stacks between them, and sort or search your library.

### Study
- **Two ways to study.** *Test yourself* to mark each card and get a score, or *Just review* to flip through freely.
- **Results that help.** See your score, the cards you missed and how long you took, then retry just the misses.
- **Adaptive spaced review.** Based on SM-2: each card has its own ease, so cards you find easy spread out (1 day, 3 days, then growing by the ease) and cards you keep missing come back often. Remembering a card late counts the real gap, and gaps get a little jitter so cards don't all fall due on the same day. My stacks shows what's due today and starts the review in one click.

### Stay on track
- **Stats page.** A six-month study calendar, the reviews due over the next two weeks, how your cards split from new to known, and the cards you miss most.
- **Daily goal and streak.** Choose a goal of 10, 20, 30 or 50 cards a day and watch a progress ring fill. Your streak and last 7 days show where you land.
- **First-run walkthrough.** New accounts get three quick tips and a sample stack they can study within a minute.
- **Try the demo.** One click from the home page gives a visitor their own guest account, already filled with six sample stacks, a few days of study history and cards due for review. Guest accounts get a small AI allowance and delete themselves after 24 hours.
- **Profile and settings.** Avatar colour, name, email and password changes, a 12-week activity grid, and logging out of other devices.

### Accounts and security
- Sign up and log in with a username or email, with email verification codes and password reset.
- Passwords are hashed and checked against known breaches. Sensitive actions ask for the password again, and logins are rate limited.
- Sessions use signed, HTTP-only cookies. The browser only ever talks to the app server, which forwards API calls to the backend.

## Tech stack

| Part | Built with |
| --- | --- |
| Frontend | React 19, React Router 8 (framework mode), TypeScript, Vite, Tailwind CSS, Framer Motion, Bootstrap Icons |
| Backend | Python 3.13, FastAPI, Uvicorn |
| Data | MySQL (stacks, cards, sessions, review schedule) and Redis (rate limits, short-lived codes) |
| AI | Llama 3.1 8B Instruct through [OpenRouter](https://openrouter.ai), using the OpenAI Python SDK |

## How it fits together

```
Browser ──► React Router app server (:5173)  ──►  FastAPI backend (:8000)  ──►  MySQL
            pages, session cookie,               auth, stacks, cards,          Redis
            /api/* proxy                          study + review, AI calls  ──► OpenRouter
```

The React Router server renders the pages and forwards every `/api/*` request to FastAPI, adding the logged-in user's token. The backend is never exposed to the browser directly.

## Getting started

### Prerequisites
- Node.js 20 or newer
- Python 3.13
- MySQL 8
- Redis
- An [OpenRouter](https://openrouter.ai) API key, for AI card generation

### 1. Clone and install

```bash
git clone https://github.com/altheagene/notable.git
cd notable
npm install

cd backend
python -m venv venv
# Windows: venv\Scripts\activate    macOS/Linux: source venv/bin/activate
pip install -r requirements.txt
```

### 2. Create the database

```bash
mysql -u root -p -e "CREATE DATABASE notable_db"
mysql -u root -p notable_db < backend/schema.sql
```

The backend also adds any newer tables and columns when it starts, so an older database is upgraded automatically.

### 3. Configure environment variables

Copy the two example files and fill them in:

```bash
cp .env.example .env                  # app server
cp backend/.env.example backend/.env  # API
```

**`.env` (app server)**

| Variable | What it's for |
| --- | --- |
| `SESSION_SECRET` | Signs the session cookie. Use a long random string. |
| `BACKEND_URL` | Where FastAPI listens, usually `http://127.0.0.1:8000`. |
| `TRUST_PROXY_HOPS` | Number of reverse proxies in front of the app. Leave `0` locally. |

**`backend/.env` (API)**

| Variable | What it's for |
| --- | --- |
| `OPENROUTER_API_KEY` | AI card generation. |
| `AI_MODEL` | Optional. OpenRouter model ids for writing cards, tried in order (separate several with commas). Defaults to free models: Nemotron 3.5 Super, then Gemma 4. |
| `AI_FREE_ONLY` | On by default: every AI request carries a $0 price cap, so it can never cost money. Set to `0` only to use a paid model on purpose. |
| `MYSQL_HOST`, `MYSQL_USER`, `MYSQL_PASSWORD`, `MYSQL_DATABASE` | Database connection (database defaults to `notable_db`). |
| `REDIS_HOST`, `REDIS_PORT` | Redis connection (defaults to `localhost:6379`). |
| `SECRET_KEY` | Signs login tokens. Changing it logs everyone out. |
| `EMAIL_MODE` | `simulate` (default) keeps emails in an in-app inbox for local testing. `brevo` sends real mail through Brevo's API; `smtp` through Gmail. |
| `BREVO_API_KEY`, `EMAIL_FROM` | Brevo API key and a sender verified in Brevo, like `Notable <you@gmail.com>`, when `EMAIL_MODE=brevo`. |
| `SMTP_EMAIL`, `SMTP_PASSWORD` | Sender account when `EMAIL_MODE=smtp` (for Gmail, use an app password). |
| `APP_URL` | Public address of the app, used in email links (defaults to `http://localhost:5173`). |

Never commit either `.env` file.

### 4. Run it

In one terminal, start the API:

```bash
cd backend
python -m uvicorn app:app --port 8000 --reload
```

In another, start the app:

```bash
npm run dev
```

Open [http://localhost:5173](http://localhost:5173) and create an account. In `simulate` email mode, verification codes appear on screen instead of being emailed.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the app with hot reload. |
| `npm run build` | Build for production. |
| `npm run start` | Serve the production build. |
| `npm run typecheck` | Generate route types and run TypeScript. |
| `python -m pytest` (in `backend/`) | Run the API tests. |

## Running the tests

The API has a test suite covering sign-up and log-in, the login lockout, stacks, cards and folders, that one user can never read or change another's stacks, quizzes and the review schedule, the demo accounts, and reading the AI's (often messy) replies.

```bash
cd backend
pip install -r requirements-dev.txt
python -m pytest
```

The tests use the MySQL server from `backend/.env` but their own `notable_test` database, which they empty and rebuild on every run, so your data is never touched. They don't need Redis or an AI key.

GitHub Actions runs these tests on every push, along with the web app's type check and build, and a build of the deploy image (`.github/workflows/ci.yml`).

## Run everything with Docker

`docker-compose.yml` starts the whole app: the web server, the API, MySQL and Redis. The database is created from `backend/schema.sql` the first time.

1. Copy `.env.example` to `.env` and set at least `SESSION_SECRET`. Add `OPENROUTER_API_KEY` to turn on the AI features.
2. Run:

   ```bash
   docker compose up --build
   ```

3. Open [http://localhost:3000](http://localhost:3000).

Data lives in Docker volumes, so it survives restarts. `docker compose down -v` deletes it.

## Deploy for free

Notable runs on free plans from two services, with no credit card needed when this was written (free plans change, so check when you sign up):

- **[Render](https://render.com)** runs the app. `render.yaml` and `deploy/render.Dockerfile` put the web server and the API in one container, so it fits Render's single free service.
- **[TiDB Cloud Starter](https://tidbcloud.com)** is the database: free and MySQL-compatible. The app creates its tables itself on first start.
- **No Redis.** Without it, rate limits are kept in the server's memory, which works with one server.

1. **Database.** Sign up at TiDB Cloud and create a *Starter* cluster. Open its **SQL Editor** and run `CREATE DATABASE notable_db;`. Then click **Connect** and note the host, port, user and password (create the password there).
2. **App.** Sign up at Render with GitHub, choose **New → Blueprint**, and pick this repository. Render reads `render.yaml` and asks for:

   | Variable | Value |
   | --- | --- |
   | `MYSQL_HOST`, `MYSQL_USER`, `MYSQL_PASSWORD` | from TiDB's Connect dialog (the user looks like `xxxx.root`) |
   | `OPENROUTER_API_KEY` | your key from [openrouter.ai](https://openrouter.ai/keys), or leave it empty to run without AI |
   | `BREVO_API_KEY`, `EMAIL_FROM` | from [Brevo](https://www.brevo.com) (free, 300 emails a day): an API key, and a sender you've verified there, like `Notable <you@gmail.com>`. Leave them empty and emails are simulated, with password reset off. |

   Everything else is preset, including a generated `SESSION_SECRET`. The first build takes a few minutes.
3. Open the `onrender.com` address Render gives you and click **Try the demo**.

**What free means here**
- After 15 minutes without visitors the app sleeps, and the next visit takes about a minute to load. A free uptime checker such as [UptimeRobot](https://uptimerobot.com) visiting every 10 minutes keeps it awake, and one service running all month stays within Render's 750 free hours.
- Files on Render's free plan are wiped on every restart, so images people upload to cards don't last. The demo's sample stacks don't use images.

## Deploy on a paid host

Notable runs as four pieces: the **web** server (`Dockerfile` in the project root), the **API** (`backend/Dockerfile`), **MySQL 8** and **Redis**. Any host that runs Docker images works. [Railway](https://railway.com) is the simplest fit, because it hosts all four in one project.

1. **Create a project** and add a MySQL database and a Redis database to it.
2. **Add the API:** a service from this GitHub repo with its root directory set to `backend`. Set its variables:

   | Variable | Value |
   | --- | --- |
   | `PORT` | `8000` |
   | `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER`, `MYSQL_PASSWORD`, `MYSQL_DATABASE` | from the MySQL service |
   | `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD` | from the Redis service |
   | `OPENROUTER_API_KEY` | your key |
   | `APP_URL` | the web service's public address |
   | `EMAIL_MODE` | `brevo` with `BREVO_API_KEY` and `EMAIL_FROM`, `smtp` with `SMTP_EMAIL` and `SMTP_PASSWORD`, or `simulate` |

   Use `/health` as the health check path. Give the API a volume at `/data/media` so uploaded images survive redeploys.
3. **Load the schema** once into the MySQL database: `mysql -h <host> -P <port> -u <user> -p <database> < backend/schema.sql`. The API adds newer columns itself when it starts.
4. **Add the web app:** a second service from the same repo, root directory `/`. Set `SESSION_SECRET` (a long random string), `BACKEND_URL` (the API's private address, such as `http://<api-service>.railway.internal:8000`) and `TRUST_PROXY_HOPS=1`. Give only this service a public domain: the API stays private.
5. Open the web address and click **Try the demo**.

**Before sharing the link:** turn on real email. Render's free plan blocks SMTP, so use `brevo` there. Until it's on, emails are simulated: sign-up codes show on screen, and on a public site password reset is switched off and the on-screen inbox only shows codes for addresses without an account, so nobody can read someone else's mail. The demo caps AI use (5 stacks per guest per hour, 200 per day across all guests) so a public link can't run up your OpenRouter bill. Change the limits in `backend/app.py` (`DEMO_AI_PER_USER`, `DEMO_AI_PER_DAY`).

## Project structure

```
app/
  routes/        pages: landing, login, My stacks, stack editor, quiz, results, profile, /api proxy
  components/    shared pieces: dialogs, the notes-to-cards generator, loading states
  app.css        styles and Notable's palette
backend/
  app.py         FastAPI routes: auth, stacks, cards, study sessions, spaced review, AI
  db.py          MySQL connection pool and transactions
  media.py       card and cover image storage
  schema.sql     database structure
public/          static files
```

## Roadmap

- Likes and public profile pages
- Credit on copies ("Copied from @maria")
- Cards from photos of textbook pages
- More ways to answer: typing and matching
- Dark mode
- Optional daily reminder emails
- Installable on phones and usable offline
- Error monitoring (for example Sentry)
