# Decisions

Keep T20 signed-out draft key checks limited to catalog endpoints and ten requests per minute per IP. No vault access. Preserve DNS pinning and Bedrock bearer credentials. Defer cost enforcement until measured. Keep backend model resolution synchronous.

Azure uses the v1 models endpoint. Cloudflare uses account-scoped Workers AI search. Bedrock rewrites only recognized AWS runtime hosts to the matching regional control plane. Vertex verifies one model with countTokens. These checks avoid chat generation.

The browser imports a curated registry and requests generated data on demand. The Node entry initializes the same registry synchronously. Checksum verification and bounded frame allocation protect the Bedrock decoder against malformed responses.
