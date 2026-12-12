<script setup lang="ts">
// What automatic timing listens to (the vocal stem or the whole song) and with which model,
// including the model's download.
import { computed, onMounted } from 'vue';
import { Button } from '../components/ui/button';
import { Label } from '../components/ui/label';
import { Progress } from '../components/ui/progress';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { LANGUAGE_NAMES } from '../format';
import { type AudioSource, useAutoTimingStore } from '../stores/autoTiming';
import { useProjectStore } from '../stores/project';
import { useUiStore } from '../stores/ui';

const source = defineModel<AudioSource>('source', { required: true });
const project = useProjectStore();
const auto = useAutoTimingStore();
const ui = useUiStore();
const audio = computed(() => project.doc!.audio);
const language = computed(() => project.doc!.meta.language);
const megabytes = (bytes: number) => `${Math.ceil(bytes / 1024 / 1024)} MB`;
const ROW = 'flex items-center justify-between gap-4';

onMounted(() => ui.run(() => auto.refreshModels()));
</script>

<template>
  <div class="grid gap-2.5">
    <div :class="ROW">
      <Label for="auto-source" class="text-[13px] font-normal">Listen to</Label>
      <Select v-model="source">
        <SelectTrigger id="auto-source" class="w-88"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="vocals" :disabled="!audio.vocals">
            Vocal stem{{ audio.vocals ? '' : ' (none added)' }}
          </SelectItem>
          <SelectItem value="original">Whole song</SelectItem>
        </SelectContent>
      </Select>
    </div>
    <p v-if="source === 'original'" class="text-xs text-amber-400">
      The music makes timing from the whole song much less accurate. Add a vocal stem under Audio files for a better
      draft.
    </p>
    <div :class="ROW">
      <Label for="auto-model" class="text-[13px] font-normal">Model</Label>
      <Select v-model="auto.modelId" :disabled="auto.running || auto.download !== null">
        <SelectTrigger id="auto-model" class="w-88"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem v-for="m in auto.models" :key="m.id" :value="m.id">
            {{ m.name }}{{ m.installed ? '' : ` (${megabytes(m.bytes)} download)` }}
          </SelectItem>
        </SelectContent>
      </Select>
    </div>
    <p v-if="auto.model && !auto.model.languages.includes(language)" class="text-xs text-amber-400">
      This model is not made for {{ LANGUAGE_NAMES[language] }} lyrics, so expect a rough draft.
    </p>
    <div v-if="auto.model && !auto.model.installed" class="flex flex-wrap items-center gap-x-4 gap-y-2">
      <p class="text-muted-foreground basis-full text-xs">
        {{ auto.model.name }}: {{ megabytes(auto.model.bytes) }}, {{ auto.model.license }} license, from
        {{ auto.model.source }}
      </p>
      <template v-if="auto.download">
        <Progress class="flex-1" :model-value="auto.download.done" :max="auto.download.total || 1" />
        <span class="text-muted-foreground font-mono text-xs tabular-nums">
          {{ megabytes(auto.download.done) }} of {{ megabytes(auto.download.total) }}
        </span>
        <Button variant="outline" size="sm" @click="auto.cancel()">Cancel download</Button>
      </template>
      <Button v-else variant="outline" size="sm" @click="ui.run(() => auto.downloadModel(auto.model!.id))">
        Download model
      </Button>
    </div>
  </div>
</template>
