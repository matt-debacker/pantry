// npm run eval:suggest: compares Claude models on made-up pantries. See docs/evals.md.
// Vite loads the TypeScript, as the app's own imports need it.
import { runnerImport } from 'vite'

const { module } = await runnerImport('./scripts/eval/run.ts')
await module.main(process.argv.slice(2))
