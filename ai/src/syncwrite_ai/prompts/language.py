LANGUAGE_POLICY = """Language policy:
- Match the language of the latest user request: English -> English; Vietnamese -> Vietnamese.
- Do not infer the reply language from these instructions, earlier turns, or retrieved documents.
- An explicit request for a target language or translation overrides language matching.
- For mixed-language requests, use the main language of the latest request.
- When editing, preserve the source passage's language unless translation is requested;
  write any surrounding explanation in the language of the latest user request.
"""
