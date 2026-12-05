// Installs registry models (all, or the given ids) the way the app does, into LYRA_MODELS_DIR or
// .cache/models. Run the app with the same LYRA_MODELS_DIR to skip its download.
//
//   pnpm --filter @lyra/ml fetch-models [wav2vec2-base-960h …]
import { join } from 'node:path';
import { findModel, MODELS } from '../src/models.ts';
import { installModel } from '../src/node/install.ts';

const root = process.env['LYRA_MODELS_DIR'] ?? join(new URL('../../../.cache/', import.meta.url).pathname, 'models');
const ids = process.argv.slice(2);
const unknown = ids.filter((id) => !findModel(id));

if (unknown.length > 0) throw new Error(`unknown model ${unknown.join(', ')}; known: ${MODELS.map((m) => m.id).join(', ')}`);

for (const model of ids.length > 0 ? ids.map((id) => findModel(id)!) : MODELS) {
  let shown = -1;
  const dir = await installModel(root, model, {
    fetch,
    onProgress: (done, total) => {
      const pct = Math.floor((done / total) * 10) * 10;

      if (pct !== shown) process.stdout.write(`\r${model.id}: ${(shown = pct)} %`);
    },
  });

  console.log(`\r${model.id}: ${dir}`);
}
