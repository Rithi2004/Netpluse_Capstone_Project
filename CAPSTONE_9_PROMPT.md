# Capstone 9 Agent Prompt

Use Copilot Agent Mode in the existing NetPulse FastAPI + React workspace from Hands-on 7. Do not open, modify, or copy code from the separate Django workspace used for Hands-on 8.

Before making changes, inspect the existing FastAPI app, SQLAlchemy models, SQLite connection, React frontend, tests, and current Git status. Preserve existing behavior and data. Do not recreate the app, reset the database, add another database, change API paths, or weaken tests. Before any database schema change, make a restorable backup of the existing local database.

Work incrementally: explain the proposed change and its expected behavior, make one focused change at a time, and review the result before proceeding to another change. Follow the repository's existing patterns and avoid unrelated edits. Run relevant focused tests after each change, then run the full test suite and report the actual results. Keep all work on the `capstone-9` branch.

From the FastAPI project directory (`fastapiCapstone-`), activate the existing virtual environment:

```powershell
.\.venv\Scripts\Activate.ps1
```

On Linux or macOS, use:

```bash
source .venv/bin/activate
```

Run the backend tests:

```bash
python -m pytest -q
```

Start the backend on port 8001:

```bash
python -m uvicorn app.main:app --reload --port 8001
```

Use Swagger at `http://127.0.0.1:8001/docs`. Start the existing React frontend from `fastapiCapstone-/frontend` with its existing npm scripts and use `http://127.0.0.1:5173`. If a requested port is occupied, check which process owns it before choosing another port; do not silently stop an unrelated process.

At completion, summarize changed files, tests and runtime checks, database backup details if applicable, and any assumptions. Do not commit or push unless explicitly requested.
