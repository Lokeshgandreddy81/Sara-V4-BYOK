# Implementation decisions

Preserve terminal results across cleanup. Default to the selected provider and require explicit approval for other destinations. A missing approval channel cannot grant new rights. Treat any cancellation without a worker acknowledgment as pending or unavailable. Keep changes local to halfdev.
