import { createApp } from 'vue';
import { createPinia } from 'pinia';
import App from './App.vue';
import './styles.css';
import { useProjectStore } from './stores/project';
import { useTransportStore } from './stores/transport';

const pinia = createPinia();
createApp(App).use(pinia).mount('#app');

// Main waits for this before closing the window, so the last edits reach disk.
const project = useProjectStore(pinia);
window.lyra.onBeforeClose(() => project.flush());

void useTransportStore(pinia).init();
if (window.lyra.testMode) void import('./test-hooks').then((m) => m.installTestHooks());
