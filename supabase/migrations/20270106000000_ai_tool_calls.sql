-- Tool use for recipe suggestions (issue #95): what Claude looked up during a call, as a
-- list of {name, inputChars, outputChars, latencyMs}. Null when no tools were offered.
-- The table is already closed to everyone but the Edge Function.
alter table public.ai_calls add column tool_calls jsonb;
