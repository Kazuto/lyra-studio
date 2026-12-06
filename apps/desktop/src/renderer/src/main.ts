import { createApp } from 'vue';
import { createPinia } from 'pinia';
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import App from './App.vue';
import './styles.css';
import { useAutoTimingStore } from './stores/autoTiming';
import { useProjectStore } from './stores/project';
import { useRenderQueueStore } from './stores/renderQueue';
import { useTransportStore } from './stores/transport';

const pinia = createPinia();

createApp(App).use(pinia).mount('#app');

// Main waits for this before closing the window, so the last edits reach disk, and a new project's
// folder gets its name, as leaving the wizard would give it (not under a running automatic timing).
const project = useProjectStore(pinia);
const autoTiming = useAutoTimingStore(pinia);

window.lyra.onBeforeClose(() => (project.naming && !autoTiming.running ? project.place() : project.flush()));

void useTransportStore(pinia).init();
useRenderQueueStore(pinia).connect();

if (window.lyra.testMode) void import('./test-hooks').then((m) => m.installTestHooks());
