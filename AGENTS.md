# AGENTS.md

## Never commit secrets

- Read secrets from environment variables and local `.env` files only. Never hardcode them.
- Never commit `.env` files, API keys, tokens, session cookies, private keys or credentials.
- Never write secrets into logs, test fixtures, reports, screenshots or commit messages. Replace them with `[REDACTED]`.
