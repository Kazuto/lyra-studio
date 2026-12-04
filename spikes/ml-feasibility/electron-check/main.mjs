// R1 check: onnxruntime-node loads and runs inside an Electron utilityProcess.
// Usage: pnpm electron-check
import { app, utilityProcess } from 'electron';
import { fileURLToPath } from 'node:url';

app.whenReady().then(() => {
  const worker = utilityProcess.fork(fileURLToPath(new URL('./worker.mjs', import.meta.url)), [], {
    stdio: 'inherit',
    serviceName: 'lyra-ml-worker',
  });
  worker.on('message', (msg) => {
    console.log(JSON.stringify(msg, null, 2));
    if (msg.done) {
      worker.kill();
      app.quit();
    }
  });
  worker.on('exit', (code) => {
    if (code !== 0) {
      console.error(`worker exited with ${code}`);
      app.exit(1);
    }
  });
});

// No windows: keep the app alive until the worker reports back.
app.on('window-all-closed', () => {});
