<script setup lang="ts">
// "Report a problem…": shows exactly what a new GitHub issue will be filled in with, then opens it in the
// browser, where the user can still change it before submitting. Nothing is sent from here.
import { ref } from 'vue';
import { ExternalLink } from '@lucide/vue';
import type { ProblemReport } from '../../shared/ipc-contract';
import { Button } from './components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './components/ui/dialog';
import { useUiStore } from './stores/ui';

const ui = useUiStore();
const shown = ref(false);
const report = ref<ProblemReport | null>(null);

/** Main opens https links from windows in the browser. */
function openIssue(url: string): void {
  window.open(url, '_blank', 'noreferrer');
  shown.value = false;
}

defineExpose({
  open: () =>
    ui.run(async () => {
      report.value = await window.lyra.help.report();
      shown.value = true;
    }),
});
</script>

<template>
  <Dialog v-model:open="shown">
    <DialogContent class="w-[min(40rem,90vw)] sm:max-w-none">
      <DialogHeader>
        <DialogTitle>Report a problem</DialogTitle>
        <DialogDescription>
          This opens a new issue on GitHub in your browser, filled in with what’s below. Describe what
          happened there; you can change or remove anything before you submit it. Nothing is sent until then.
        </DialogDescription>
      </DialogHeader>
      <dl
        v-if="report"
        class="grid grid-cols-[110px_1fr] gap-x-3 gap-y-1.5 text-xs"
        data-testid="report-fields"
      >
        <dt class="text-muted-foreground">Version</dt>
        <dd>{{ report.version }}</dd>
        <dt class="text-muted-foreground">System</dt>
        <dd>{{ report.os }}</dd>
        <dt class="text-muted-foreground">Automatic timing</dt>
        <dd>{{ report.provider }}</dd>
        <dt class="text-muted-foreground">Log</dt>
        <dd class="min-w-0">
          <pre
            class="bg-muted max-h-[40vh] overflow-auto rounded-md p-2 font-mono text-[11px] leading-snug break-all whitespace-pre-wrap"
            data-testid="report-logs"
            >{{ report.logs || 'Empty' }}</pre>
        </dd>
      </dl>
      <DialogFooter>
        <Button variant="outline" @click="shown = false">Cancel</Button>
        <Button v-if="report" @click="openIssue(report.url)"><ExternalLink />Open GitHub</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
