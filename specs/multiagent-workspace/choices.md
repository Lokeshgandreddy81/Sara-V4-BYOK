# Implementation decisions

Preserve terminal results across cleanup. Default to the selected provider and require explicit approval for other destinations. A missing approval channel cannot grant new rights. Treat any cancellation without a worker acknowledgment as pending or unavailable. Keep changes local to halfdev.

F04 adds an optional chat request field, `approvedFallbacks`, containing up to three explicit provider and baseUrl pairs. The endpoint must match the user's vault entry or its catalog default. The browser sends no secondary approvals by default. This is an API opt-in. A destination picker belongs in the future approval UI. No environment fallback or host key can grant secondary access.

S3 treats a site approval as the user's answer to a per-origin question, never as a side effect of a permission mode: Auto mode's allow-all rules do not approve browsing, so the `browser` type needs Ask mode. An approval covers the whole origin (scheme, host and port) for the rest of the run, not a single URL, which keeps prompts to one per site. Screenshots and uploads stay off for this type because both write into the workspace; they can return with the preview-gated implementer (S4).
