<script setup lang="ts">
import { ref } from 'vue';
import { Button } from '../components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../components/ui/dialog';
import AudioFileRows from '../wizard/AudioFileRows.vue';

const shown = ref(false);

defineExpose({ open: () => (shown.value = true) });
</script>

<template>
  <Dialog v-model:open="shown">
    <DialogContent class="w-[min(44rem,90vw)] sm:max-w-none" @interact-outside="(e) => e.preventDefault()">
      <DialogHeader>
        <DialogTitle>Audio files</DialogTitle>
      </DialogHeader>
      <div>
        <AudioFileRows />
      </div>
      <DialogFooter>
        <Button variant="outline" @click="shown = false">Close</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
