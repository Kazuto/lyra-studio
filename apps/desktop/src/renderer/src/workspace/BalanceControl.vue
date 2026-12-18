<script setup lang="ts">
// The balance between the song's stems, in a popover from the transport bar: from the instrumental alone
// through the song as it is to the vocals alone, as far as the project's stems go. Turning the vocals up is
// a guide while tapping; the instrumental alone is what the video will sound like.
import { computed, ref } from 'vue';
import { MicVocal } from '@lucide/vue';
import { balanceRange, clampBalance, describeBalance, snapBalance, stemAt } from '../audio/balance';
import { Button } from '../components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '../components/ui/popover';
import { Slider } from '../components/ui/slider';
import { cn } from '../lib/utils';
import { useTransportStore } from '../stores/transport';

const transport = useTransportStore();

const range = computed(() => balanceRange(transport.stems));
/** The editor's balance, as far as this project's stems allow. */
const value = computed(() => clampBalance(transport.balance, transport.stems));
/** What is heard, or why the stem the balance needs isn't heard yet. */
const summary = computed(() => {
  const stem = stemAt(value.value);
  const state = stem && transport.stemStates[stem];

  if (state === 'loading') return `Preparing the ${stem}…`;

  if (state === 'failed') return `The ${stem} can't be played`;

  return describeBalance(value.value);
});
/** The ends of the slider and its middle, where the song is, when it is in between. */
const labels = computed(() => [
  range.value.min < 0 ? 'Instrumental' : 'Song',
  range.value.min < 0 && range.value.max > 0 ? 'Song' : null,
  range.value.max > 0 ? 'Vocals' : 'Song',
]);

/**
 * Whether the slider was last moved by key. A drag or click near the middle snaps to the song; an arrow
 * key steps through it, or a step away from the song would snap straight back.
 */
const byKey = ref(false);

function set(percent: number | undefined): void {
  if (percent !== undefined) transport.setBalance(byKey.value ? percent / 100 : snapBalance(percent / 100));
}
</script>

<template>
  <Popover>
    <PopoverTrigger as-child>
      <Button
        variant="ghost"
        size="icon"
        :class="cn('text-muted-foreground', value !== 0 && 'text-primary hover:text-primary')"
        aria-label="Vocal balance"
        :title="`Vocal balance: ${summary}`"
      >
        <MicVocal />
      </Button>
    </PopoverTrigger>
    <PopoverContent class="flex w-64 flex-col gap-3" side="top" data-testid="balance">
      <div class="flex items-baseline justify-between gap-2">
        <span class="text-sm font-medium">Vocal balance</span>
        <span class="text-muted-foreground text-xs" data-testid="balance-summary">{{ summary }}</span>
      </div>
      <div class="relative flex items-center" @keydown.capture="byKey = true" @pointerdown.capture="byKey = false">
        <!-- The song, in the middle of a slider that goes both ways. -->
        <span
          v-if="labels[1]"
          class="bg-muted-foreground/60 pointer-events-none absolute top-1/2 left-1/2 h-3 w-px -translate-1/2"
          aria-hidden="true"
        ></span>
        <!-- No fill from the left end: the song is in the middle. -->
        <Slider
          class="[&_[data-slot=slider-range]]:hidden"
          :model-value="[Math.round(value * 100)]"
          :min="range.min * 100"
          :max="range.max * 100"
          :step="1"
          thumb-label="Balance"
          @update:model-value="(v) => set(v?.[0])"
          @dblclick="transport.setBalance(0)"
        />
      </div>
      <div class="text-muted-foreground grid grid-cols-3 text-xs" aria-hidden="true">
        <span>{{ labels[0] }}</span>
        <span class="text-center">{{ labels[1] }}</span>
        <span class="text-right">{{ labels[2] }}</span>
      </div>
      <p class="text-muted-foreground text-xs text-pretty">
        Turn the vocals up to hear the singer while timing, or take them out to hear what the video will sound
        like. Double-click goes back to the song.
      </p>
    </PopoverContent>
  </Popover>
</template>
