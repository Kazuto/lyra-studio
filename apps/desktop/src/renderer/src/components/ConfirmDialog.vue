<script setup lang="ts">
// A question with Cancel and an action, in place of window.confirm(): `ask()` resolves with the answer.
// Escape cancels.
import { ref } from 'vue';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from './ui/alert-dialog';
import { Button } from './ui/button';

const open = ref(false);
const question = ref({ title: '', message: '', action: '' });
let answer: ((yes: boolean) => void) | null = null;

function ask(title: string, message: string, action: string): Promise<boolean> {
  question.value = { title, message, action };
  open.value = true;

  return new Promise((resolve) => (answer = resolve));
}

function settle(yes: boolean): void {
  open.value = false;
  answer?.(yes);
  answer = null;
}

defineExpose({ ask });
</script>

<template>
  <AlertDialog :open="open" @update:open="(value) => !value && settle(false)">
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>{{ question.title }}</AlertDialogTitle>
        <AlertDialogDescription>{{ question.message }}</AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <!-- Plain buttons: reka's AlertDialogAction closes the dialog before its click handler runs. -->
        <Button variant="outline" @click="settle(false)">Cancel</Button>
        <Button @click="settle(true)">{{ question.action }}</Button>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
</template>
