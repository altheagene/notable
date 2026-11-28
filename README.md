# Notable

**Study smarter, stay organized, and make every review count.**

Notable is a web-based flashcard app with AI built in. Type a topic or paste your own notes and Notable writes the cards for you. Or build stacks by hand. Then study with active recall while spaced review brings each card back just before you'd forget it.

Making study material takes less time, so you spend more of it learning. Whether you're preparing for an exam, picking up a new language or revisiting old topics, Notable turns information into short, manageable study sessions.

## Features

### Make cards
- **Generate from a topic.** Type "mitosis" or "Spanish verbs" and the AI writes a full stack.
- **Generate from your notes.** Paste class notes or load a `.txt` or `.md` file. The AI uses only what's in your notes, and you check, edit or untick every draft before anything is saved.
- **Build by hand.** The stack editor has drag-to-reorder cards, card images, tags, colours and cover images.
- **Folders and search.** Group stacks into folders, drag stacks between them, and sort or search your library.

### Study
- **Two ways to study.** *Test yourself* to mark each card and get a score, or *Just review* to flip through freely.
- **Results that help.** See your score, the cards you missed and how long you took, then retry just the misses.
- **Spaced review.** Every card you test goes on a review ladder (1, 3, 7, 14, 30, 60 and 120 days). Missed cards come back tomorrow, and known ones move further out. My stacks shows what's due today and starts the review in one click.

### Stay on track
- **Daily goal and streak.** Choose a goal of 10, 20, 30 or 50 cards a day and watch a progress ring fill. Your streak and last 7 days show where you land.
- **First-run walkthrough.** New accounts get three quick tips and a sample stack they can study within a minute.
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
| `MYSQL_HOST`, `MYSQL_USER`, `MYSQL_PASSWORD`, `MYSQL_DATABASE` | Database connection (database defaults to `notable_db`). |
| `REDIS_HOST`, `REDIS_PORT` | Redis connection (defaults to `localhost:6379`). |
| `SECRET_KEY` | Signs login tokens. Changing it logs everyone out. |
| `EMAIL_MODE` | `simulate` (default) keeps emails in an in-app inbox for local testing. `smtp` sends real mail. |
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

A `Dockerfile` is included for the app server. Run the backend, MySQL and Redis alongside it.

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

- Import cards from PDFs and photos of textbook pages
- More ways to answer: typing, multiple choice and matching
- Dark mode
- Sharing stacks by link, and CSV import and export
- Optional daily reminder emails
- Installable on phones and usable offline
