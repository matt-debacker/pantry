# Comparing models for recipe ideas

An eval set is a fixed exam for the model. Each question is a made-up pantry, and the answer is
marked by rules written beforehand. Change the model, the effort or the prompt, sit the exam again,
and the two scores can be compared (#78).

```mermaid
flowchart LR
  S[Scenario: made-up pantry] --> R[Request, built as the app builds it]
  R --> F[The suggest-recipes handler and prompt]
  F --> M[Claude]
  M --> C[Rule checks, using the app's stock logic]
  C --> T[Table: rules broken, food used, shopping, cost, speed]
  M --> H[You score the recipes 1 to 5]
```

## Scenarios

One file each in `test/fixtures/suggest/`. `about` says what it tests. A good scenario is one a weak
answer would fail: the vegan one has eggs about to expire, so "use what expires" pulls against
"vegan".

## What is marked

| Mark | How |
| --- | --- |
| Rules broken | Banned food, expired meat, a cuisine only in the title, a repeated title, not 3 recipes |
| Expiring food used | Share of expired and soon-to-expire items in at least one recipe |
| To buy, big shops | Worked out by the app's own stock logic |
| Cost and speed | Tokens and time of each call. Time is from your machine, not through Supabase |
| Quality | Your 1 to 5 score. No rule can tell whether a dish sounds good |

The word checks are blunt, so read the broken rules before trusting the count. Each scenario runs 3
times, as a model can pass once and fail the next.

## Running it

It calls the real API and costs money, so it never runs in CI. Put `ANTHROPIC_API_KEY=...` in
`.env.local`, which git ignores, then:

```sh
npm run eval:suggest                  # says how many calls and about what cost, sends nothing
npm run eval:suggest -- --yes         # Haiku 5.5 at low and medium, Sonnet 5.6 at low
npm run eval:suggest -- --model claude-opus-5-6 --effort low --yes
npm run eval:suggest -- --only vegan --runs 1 --yes
```

Results go to `eval-results/`, which git ignores.
