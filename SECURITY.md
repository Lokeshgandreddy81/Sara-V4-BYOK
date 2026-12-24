# Security Policy

## Reporting a Vulnerability

Please **do not** report security vulnerabilities through public GitHub issues.

Instead, report them privately by emailing the maintainers (or via GitHub Private Vulnerability Reporting on this repository) with:

- A clear description of the vulnerability and its potential impact.
- Steps to reproduce or a minimal proof of concept.
- Any affected files, endpoints, or versions.

We will acknowledge your report within 48 hours and work with you on a coordinated fix and disclosure timeline.

## Security Practices

- **Secrets:** Never commit API keys, tokens, or `.env.local` files. This repo runs automated secret scanning via `npm run audit:secrets` and `.github/workflows/security.yml`.
- **BYOK Credentials:** User provider keys are handled through envelope encryption and must never be logged or exposed to the client.
- **Sandboxed Rendering:** Untrusted interactive widget output executes inside an isolated `sandbox="allow-scripts allow-forms"` iframe with a strict CSP and message-channel origin verification.
